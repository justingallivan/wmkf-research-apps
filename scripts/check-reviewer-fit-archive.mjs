// Offline only. Pass the original four-fit jobs directory and receipts.csv.
// Report identifiers and validation failures, never paper text or identities.
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { verifyFitBundle } from '../lib/services/workbench/reviewer-fit-archive.js';
import { validateFitAnswer } from '../lib/services/workbench/reviewer-fit-fixture.js';

const [, , directory, manifest, destination] = process.argv;
if (!directory || !manifest) throw new Error('Expected a four-fit archive directory and receipts.csv');
const read = name => readFileSync(join(directory, name), 'utf8');
const sha = value => createHash('sha256').update(value).digest('hex');
const prompt = sha(read('prompt'));
const jobs = JSON.parse(read('jobs'));
const lines = readFileSync(manifest, 'utf8').trim().split(/\r?\n/);
if (!lines.shift()?.startsWith('request,slot,requested,reported,provider,stop,input_sha256,prompt_sha256,')) {
  throw new Error('Unrecognized receipt manifest');
}
// The archived index contains only unquoted numeric fields, IDs and digests.
const receipts = new Map(lines.map(line => {
  const [request, slot, model, reported, provider, stop, inputHash, promptHash, seconds, cost] = line.split(',');
  return [`${request}-${slot}-${model}`, { reported, provider, stop, inputHash, promptHash, seconds, cost }];
}));
if (!jobs.length || jobs.length !== lines.length || receipts.size !== jobs.length) throw new Error('Incomplete archive');

function pack(job) {
  const index = receipts.get(job.id);
  if (!index || job.id !== `${job.n}-${job.slot}-${job.model}` || !/^\d+-\d+-claude-[a-z0-9-]+$/.test(job.id)) {
    throw new Error('Invalid or repeated job ID');
  }
  receipts.delete(job.id);
  const raw = read(job.id + '.receipt');
  const result = JSON.parse(raw);
  const model = result.modelUsage?.[job.model];
  if (prompt !== index.promptHash || sha(job.input) !== index.inputHash) throw new Error('Input mismatch');
  if (result.is_error !== false || result.stop_reason !== 'end_turn' || result.stop_reason !== index.stop
    || !model || Object.keys(result.modelUsage).length !== 1 || !(model.outputTokens > 0)
    || model.provider !== 'firstParty' || index.provider !== model.provider
    || model.canonicalModel !== index.reported || model.canonicalModel !== job.model
    || result.duration_ms / 1000 !== Number(index.seconds) || result.total_cost_usd !== Number(index.cost)) {
    throw new Error('Unverified receipt for ' + job.id);
  }
  const { name, person, explicitlyExcluded, observations, required } = JSON.parse(job.input);
  const works = observations.filter(o => o.kind === 'work');
  if (!name || name !== person || explicitlyExcluded !== false || !works.length
    || !observations.some(o => o.kind === 'identity' && o.value === 'matched' && o.person === person)
    || works.some(o => o.person !== person || !o.source || !o.value || !job.mapping[o.id])
    || new Set(works.map(o => o.id)).size !== works.length) throw new Error('Ambiguous record attribution');
  const packet = works.map(o => ({
    id: o.id, sourceId: job.mapping[o.id], summary: o.value, source: o.source, date: o.date,
  }));
  const receipt = {
    kind: 'archive', version: job.id, requestedModel: job.model, providerReportedModel: model.canonicalModel,
    provider: model.provider, durationMs: result.duration_ms, usage: { input: model.inputTokens, output: model.outputTokens },
    inputHash: index.inputHash, promptHash: prompt, receiptHash: sha(raw), responseHash: sha(result.result),
  };
  let answer;
  try {
    answer = JSON.parse(result.result.trim().replace(/^```(?:json)?\s*/, '').replace(/\s*```$/, ''));
  } catch {
    return { receipt, status: 'malformed response' };
  }
  const workIds = new Set(packet.map(w => w.id));
  const ratings = validateFitAnswer(answer, required.map((_, i) => i + 1), workIds, receipt);
  if (!ratings) {
    const nonWork = Array.isArray(answer?.ratings) && answer.ratings.some(r =>
      Array.isArray(r?.citations) && r.citations.some(id => !workIds.has(id)));
    return { receipt, status: nonWork ? 'non-work citation' : 'invalid ratings' };
  }
  return { receipt, status: 'validated', request: job.n, slot: job.slot, name, required, packet, ratings };
}

const cases = jobs.map(pack).sort((a, b) => a.receipt.version.localeCompare(b.receipt.version, 'en'));
const bundle = JSON.stringify(cases);
verifyFitBundle(bundle);
console.log(sha(bundle));
const counts = {};
for (const { receipt, status, ratings } of cases) {
  const group = counts[receipt.requestedModel] ??= {};
  group[status] = (group[status] || 0) + 1;
  for (const { fit } of ratings || []) group[fit] = (group[fit] || 0) + 1;
  if (status !== 'validated') console.log(receipt.version, status);
}
console.log(JSON.stringify(counts));
if (destination) writeFileSync(destination, bundle, { mode: 0o600, flag: 'wx' });
