-- Empty by default. Only release operators provision policies, never a browser.
CREATE TABLE IF NOT EXISTS proposal_discussion_pilots (
  environment text NOT NULL CHECK (environment IN ('local','test','preview','production')),
  origin text NOT NULL,
  target_host text NOT NULL,
  tenant_id uuid NOT NULL,
  api_id uuid NOT NULL,
  client_id uuid NOT NULL,
  enabled boolean NOT NULL DEFAULT false,
  staff_oids uuid[] NOT NULL DEFAULT '{}',
  all_admitted_requests boolean NOT NULL DEFAULT false,
  request_ids uuid[] NOT NULL DEFAULT '{}',
  generation uuid NOT NULL UNIQUE,
  audit_key uuid NOT NULL DEFAULT gen_random_uuid(),
  PRIMARY KEY (environment, origin),
  -- Broader document selection is an explicit single-user production decision.
  CHECK (NOT all_admitted_requests OR
    (environment='production' AND cardinality(staff_oids)=1 AND cardinality(request_ids)=0)),
  CHECK (NOT enabled OR (cardinality(staff_oids)>0 AND
    (all_admitted_requests OR cardinality(request_ids)>0)))
);

-- Any change invalidates every reference, including disable followed by re-enable.
CREATE OR REPLACE FUNCTION rotate_proposal_pilot() RETURNS trigger LANGUAGE plpgsql AS $rotate$
BEGIN
  NEW.generation := gen_random_uuid();
  RETURN NEW;
END
$rotate$;
CREATE OR REPLACE TRIGGER rotate_proposal_pilot BEFORE INSERT OR UPDATE
ON proposal_discussion_pilots FOR EACH ROW EXECUTE FUNCTION rotate_proposal_pilot();

-- Shared across requests, origins and policy generations in this environment.
CREATE TABLE IF NOT EXISTS proposal_discussion_quotas (
  environment text NOT NULL,
  owner_oid uuid NOT NULL,
  checks timestamptz[] NOT NULL DEFAULT '{}',
  attempts timestamptz[] NOT NULL DEFAULT '{}',
  leases jsonb NOT NULL DEFAULT '{}',
  touched_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (environment, owner_oid)
);

CREATE OR REPLACE FUNCTION reserve_proposal_work(env text, actor uuid, ticket uuid)
RETURNS boolean LANGUAGE plpgsql AS $reserve$
DECLARE
  bucket proposal_discussion_quotas%ROWTYPE;
  stamp timestamptz;
  recent timestamptz[];
  active jsonb;
BEGIN
  INSERT INTO proposal_discussion_quotas(environment,owner_oid) VALUES(env,actor)
    ON CONFLICT DO NOTHING;
  SELECT * INTO STRICT bucket FROM proposal_discussion_quotas
    WHERE environment=env AND owner_oid=actor FOR UPDATE;
  stamp := clock_timestamp();
  -- A null ticket charges only the cheap request budget, before Dataverse.
  IF ticket IS NULL THEN
    recent := ARRAY(SELECT t FROM unnest(bucket.checks) t WHERE t>stamp-interval '60 seconds');
    IF cardinality(recent)>=90 THEN RETURN false; END IF;
    UPDATE proposal_discussion_quotas SET checks=array_append(recent,stamp), touched_at=stamp
      WHERE environment=env AND owner_oid=actor;
    RETURN true;
  END IF;
  recent := ARRAY(SELECT t FROM unnest(bucket.attempts) t WHERE t>stamp-interval '60 seconds');
  SELECT COALESCE(jsonb_object_agg(key,value),'{}') INTO active
    FROM jsonb_each_text(bucket.leases) WHERE value::timestamptz>stamp;
  IF cardinality(recent)>=30 OR (SELECT count(*) FROM jsonb_object_keys(active))>=2 THEN
    RETURN false;
  END IF;
  UPDATE proposal_discussion_quotas SET attempts=array_append(recent,stamp),
    leases=active || jsonb_build_object(ticket::text,stamp+interval '75 seconds'), touched_at=stamp
    WHERE environment=env AND owner_oid=actor;
  RETURN true;
END
$reserve$;
