-- Keep only a canonical document link across two-hour discussion lifetimes.
-- A policy rotation still invalidates every discussion reference.
SET LOCAL lock_timeout = '5s';
CREATE TABLE proposal_analysis_links (
  environment text NOT NULL,
  origin text NOT NULL,
  target_host text NOT NULL,
  tenant_id uuid NOT NULL,
  profile_id integer NOT NULL REFERENCES user_profiles(id) ON DELETE CASCADE,
  owner_oid uuid NOT NULL,
  request_id uuid NOT NULL,
  artifact_url text NOT NULL CHECK (artifact_url ~ '^https://claude[.]ai/artifact/[A-Za-z0-9_-]{1,128}$'),
  PRIMARY KEY (environment, origin, target_host, tenant_id, profile_id, owner_oid, request_id),
  UNIQUE (environment, origin, target_host, tenant_id, profile_id, owner_oid, artifact_url)
);

CREATE FUNCTION proposal_analysis_url(d proposal_discussions) RETURNS text
LANGUAGE sql STABLE AS $lookup$
  SELECT l.artifact_url FROM proposal_discussion_pilots p
  JOIN proposal_analysis_links l USING (environment, origin, target_host, tenant_id)
  WHERE p.generation::text = d.realm AND p.enabled
    AND l.profile_id = d.profile_id AND l.owner_oid = d.owner_oid AND l.request_id = d.request_id
    AND d.owner_oid = ANY(p.staff_oids) AND (p.all_admitted_requests OR d.request_id = ANY(p.request_ids))
$lookup$;

CREATE FUNCTION remember_proposal_analysis() RETURNS trigger LANGUAGE plpgsql AS $remember$
DECLARE
  link text := substring(NEW.draft FROM chr(10) || '(https://claude[.]ai/artifact/[A-Za-z0-9_-]{1,128})$');
BEGIN
  IF link IS NULL OR NOT NEW.delivered THEN RETURN NEW; END IF;
  INSERT INTO proposal_analysis_links
    SELECT environment, origin, target_host, tenant_id, NEW.profile_id, NEW.owner_oid, NEW.request_id, link
    FROM proposal_discussion_pilots p WHERE p.generation::text = NEW.realm AND enabled
      AND NEW.owner_oid = ANY(staff_oids) AND (all_admitted_requests OR NEW.request_id = ANY(request_ids))
    ON CONFLICT DO NOTHING;
  IF proposal_analysis_url(NEW) IS DISTINCT FROM link THEN
    RAISE EXCEPTION 'Analysis link mismatch';
  END IF;
  RETURN NEW;
END
$remember$;

CREATE TRIGGER remember_proposal_analysis_after_return AFTER UPDATE OF draft ON proposal_discussions
  FOR EACH ROW WHEN (NEW.draft IS NOT NULL) EXECUTE FUNCTION remember_proposal_analysis();

-- Adopt the final link from authorized current drafts only, via the same trigger.
UPDATE proposal_discussions d SET draft = draft
  WHERE delivered AND expires_at > NOW() AND draft IS NOT NULL
    AND EXISTS (SELECT 1 FROM proposal_discussion_pilots p WHERE p.generation::text = d.realm
      AND enabled AND d.owner_oid = ANY(staff_oids) AND (all_admitted_requests OR d.request_id = ANY(request_ids)));
