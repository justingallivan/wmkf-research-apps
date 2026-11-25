// Run against frozen contact-stage JSON. The audit is used separately, after output is frozen.
// Bundle with esbuild --bundle --platform=node --packages=external before running.
const fs = require('node:fs');
const path = require('node:path');
const { lookupFindProfile } = require('../lib/services/contact-enrichment/find-mailbox');

async function main() {
  const [input, output] = process.argv.slice(2);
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
      const email = row.contact?.email || null;
      let review = previous || null;
      if (!email && !previous && ['enriched', 'unverified'].includes(row.stage)) {
        review = await lookupFindProfile(row.candidate || { name: row.name, suggestedInstitution: row.institution }, { credentials });
      }
      const result = { proposal: row.n, slot: row.id, name: row.name, stage: row.stage, email, review,
        route: email ? 'existing primary' : previous ? 'existing mailbox review' : 'new lookup' };
      fs.writeFileSync(dest + '.tmp', JSON.stringify(result));
      fs.renameSync(dest + '.tmp', dest);
    }
  }
  await Promise.all(Array.from({length: 5}, worker));
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
