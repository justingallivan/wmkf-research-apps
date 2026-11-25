// Run against frozen contact-stage JSON. The audit is used separately, after output is frozen.
// Bundle with esbuild --bundle --platform=node --packages=external before running.
const fs = require('node:fs');
const path = require('node:path');
const { lookupFindProfile, reviewFindMailbox, mailboxReviewReason } = require('../lib/services/contact-enrichment/find-mailbox');

async function main() {
  const [input, output, priorReplay] = process.argv.slice(2);
  const credentials = { serpApiKey: process.env.SERP_API_KEY };
  if (!credentials.serpApiKey || !process.env.OPENALEX_API_KEY) throw Error('Missing lookup credentials');
  const budget = new URL('https://api.openalex.org/rate-limit');
  budget.searchParams.set('api_key', process.env.OPENALEX_API_KEY);
  const response = await fetch(budget);
  const limits = (await response.json()).rate_limit;
  if (!response.ok || !(limits?.daily_budget_usd <= 1 && limits?.prepaid_remaining_usd === 0)) {
    throw Error('Could not confirm OpenAlex daily allowance');
  }
  const files = fs.readdirSync(input).filter(file => file.endsWith('.json'));
  fs.mkdirSync(output, { recursive: true });
  let index = 0;
  async function worker() {
    while (index < files.length) {
      const file = files[index++];
      const dest = path.join(output, file);
      if (fs.existsSync(dest)) continue;
      const row = JSON.parse(fs.readFileSync(path.join(input, file)));
      const previous = row.contact?.tierResults?.find_mailbox;
      let email = row.contact?.email || null;
      let route = email ? 'existing primary' : previous ? 'existing mailbox review' : 'new lookup';
      let review = previous || null;
      if (email && mailboxReviewReason(row.candidate, row.contact) === 'search_ownership') {
        await reviewFindMailbox(row.candidate, row.contact, { useSerpSearch: true, credentials });
        email = row.contact.email;
        review = row.contact.tierResults.find_mailbox || row.contact.tierResults.find_primary_ownership;
        route = 'primary ownership check';
      } else if (priorReplay) {
        const prior = JSON.parse(fs.readFileSync(path.join(priorReplay, file)));
        if (prior.slot !== row.id || prior.proposal !== row.n || prior.email !== email) throw Error('Frozen replay mismatch');
        review = prior.review;
        route = prior.route;
      } else if (!email && !previous && ['enriched', 'unverified'].includes(row.stage)) {
        review = await lookupFindProfile(row.candidate || { name: row.name, suggestedInstitution: row.institution }, { credentials });
      }
      const result = { proposal: row.n, slot: row.id, name: row.name, stage: row.stage, email, review,
        route };
      fs.writeFileSync(dest + '.tmp', JSON.stringify(result));
      fs.renameSync(dest + '.tmp', dest);
    }
  }
  await Promise.all(Array.from({length: 5}, worker));
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
