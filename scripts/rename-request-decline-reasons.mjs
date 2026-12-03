/** Rename four Decline Reason labels to the D83 (12) wording; dry run by default.
 * node scripts/rename-request-decline-reasons.mjs --target=prod [--execute]
 * Owner runs with the standard target/write interlock. Option values are
 * unchanged, so no request row changes. Each renamed option must currently show
 * its `previousLabel` (shared/config/triageReasons.js) or already the new label.
 * After a verified rename, remove `previousLabel` from triageReasons.js.
 */
import clientModule from '../lib/dataverse/client.js';
import { classifyTarget } from '../lib/dataverse/core/interlock.js';
import { TRIAGE_REASONS } from '../shared/config/triageReasons.js';
const args = process.argv.slice(2);
if (!args.includes('--target=prod') || args.some(a => !['--target=prod', '--execute'].includes(a))) throw new Error('Specify --target=prod [--execute]');
const { loadEnvLocal, getAccessToken, createClient } = clientModule;
loadEnvLocal();
const resourceUrl = process.env.DYNAMICS_URL;
if (classifyTarget(resourceUrl) !== 'production') throw new Error('Registered Production target required');
const execute = args.includes('--execute');
const client = createClient({ resourceUrl, token: await getAccessToken(resourceUrl), solutionUniqueName: 'wmkfResearchReviewAppSuite', dryRun: !execute });
const path = "/EntityDefinitions(LogicalName='akoya_request')/Attributes(LogicalName='wmkf_declinereason')/Microsoft.Dynamics.CRM.PicklistAttributeMetadata?$expand=OptionSet($select=Options,IsGlobal)";
const renamed = TRIAGE_REASONS.filter(option => option.previousLabel);
const english = option => option.Label?.LocalizedLabels?.find(l => l.LanguageCode === 1033)?.Label;
async function inspect() {
  const result = await client.get(path);
  if (!result.ok || !Array.isArray(result.body?.OptionSet?.Options)) throw new Error('Decline Reason metadata unavailable');
  if (result.body.OptionSet.IsGlobal === true) throw new Error('Expected a local picklist; stop before changing a shared option set');
  const options = result.body.OptionSet.Options;
  const pending = [];
  for (const intended of renamed) {
    const live = options.find(option => option.Value === intended.value);
    if (!live) throw new Error(`Expected existing option ${intended.value} is missing`);
    const current = english(live);
    if (current === intended.label) continue;
    if (current !== intended.previousLabel) throw new Error(`Value ${intended.value} shows "${current}", expected "${intended.previousLabel}"`);
    if (options.some(option => option.Value !== intended.value && english(option) === intended.label)) throw new Error(`Label ${intended.label} is used by another value`);
    pending.push({ value: intended.value, from: current, to: intended.label });
  }
  return pending;
}
const pending = await inspect();
if (!execute) console.log(JSON.stringify({ dryRun: true, target: new URL(resourceUrl).hostname, renames: pending }, null, 2));
else {
  for (const option of pending) {
    const result = await client.post('/UpdateOptionValue', {
      EntityLogicalName: 'akoya_request', AttributeLogicalName: 'wmkf_declinereason', Value: option.value, MergeLabels: true,
      Label: { '@odata.type': 'Microsoft.Dynamics.CRM.Label', LocalizedLabels: [{ '@odata.type': 'Microsoft.Dynamics.CRM.LocalizedLabel', Label: option.to, LanguageCode: 1033 }] },
    });
    if (!result.ok) throw new Error(`Rename unconfirmed for ${option.value}; inspect before retrying`);
    console.log(`Renamed ${option.value}: ${option.from} → ${option.to}`);
  }
  { // Publish on execute reruns too: a previous rename may have stopped before publish.
    const published = await client.post('/PublishXml', { ParameterXml: '<importexportxml><entities><entity>akoya_request</entity></entities></importexportxml>' });
    if (!published.ok) throw new Error('Publish failed; renamed labels may be unpublished. Inspect before retrying');
  }
  if ((await inspect()).length) throw new Error('Published metadata readback incomplete; do not remove previousLabel');
  console.log('Verified: all four renamed decline reasons show the new labels.');
}
