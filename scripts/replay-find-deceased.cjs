// Bundle with esbuild --platform=node --bundle --packages=external. No model or CRM calls.
// Input: read-only frozen contact rows. Output: one eligibility result per proposal slot.
const fs = require('node:fs');
const path = require('node:path');
const { findDeceasedEvidence } = require('../lib/services/contact-enrichment/find-deceased');
const { SerpContactService } = require('../lib/services/serp-contact-service');
const { isCandidateSelectable, canConfirmCandidateForPromotion } = require('../shared/components/reviewers/reviewer-search-logic');

async function main() {
  const [input, output, searchCache] = process.argv.slice(2);
  const credentials = { serpApiKey: process.env.SERP_API_KEY };
  if (!credentials.serpApiKey) throw Error('Missing SerpAPI credentials');
  fs.mkdirSync(output, { recursive: true });
  const files = fs.readdirSync(input).filter(f => f.endsWith('.json'));
  let next = 0;
  async function worker() {
    while (next < files.length) {
      const file = files[next++];
      const target = path.join(output, file);
      if (fs.existsSync(target)) continue;
      const row = JSON.parse(fs.readFileSync(path.join(input, file)));
      const candidate = row.candidate || { name: row.name, suggestedInstitution: row.institution, verified: false };
      const queryFile = searchCache && path.join(searchCache, file);
      const search = async (q, key, options) => {
        if (queryFile && fs.existsSync(queryFile)) {
          const cached = JSON.parse(fs.readFileSync(queryFile));
          if (cached.q.toLowerCase() === q.toLowerCase()) return cached.hits;
        }
        const hits = await SerpContactService.searchOrganicResults(q, key, options);
        if (queryFile) fs.writeFileSync(queryFile, JSON.stringify({ name: candidate.name, q, hits }));
        return hits;
      };
      const unavailable = new Set();
      const decision = await findDeceasedEvidence(candidate, { credentials, useSerpSearch: true, search,
        onUnavailable: source => unavailable.add(source) });
      const eligibilityStatus = decision?.status || row.contact?.eligibilityStatus || 'unknown';
      const card = { ...candidate, contactEnrichment: row.contact, eligibilityStatus };
      const result = { proposal: row.n, slot: row.id, name: row.name, stage: row.stage, eligibilityStatus,
        unavailable: [...unavailable], evidence: decision?.evidence || row.contact?.eligibilityEvidence || null, selectable: isCandidateSelectable(card), canConfirmForPromotion: canConfirmCandidateForPromotion(card) };
      fs.writeFileSync(target + '.tmp', JSON.stringify(result));
      fs.renameSync(target + '.tmp', target);
    }
  }
  await Promise.all(Array.from({ length: 8 }, worker));
}
main().catch(err => { console.error(err.message); process.exitCode = 1; });
