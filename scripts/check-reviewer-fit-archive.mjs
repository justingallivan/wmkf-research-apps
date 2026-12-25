// Offline only. Pass the original four-fit jobs directory and receipts.csv.
// Report identifiers and validation failures, never paper text or identities.
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { validateFitAnswer } from '../lib/services/workbench/reviewer-fit-fixture.js';

const [, , directory, manifest] = process.argv;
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
  const [request, slot, model, reported, provider, stop, inputHash, promptHash] = line.split(',');
  return [`${request}-${slot}-${model}`, { reported, provider, stop, inputHash, promptHash }];
}));
if (!jobs.length || jobs.length !== lines.length || receipts.size !== jobs.length) throw new Error('Incomplete archive');

function check(job) {
  const index = receipts.get(job.id);
  if (!index || job.id !== `${job.n}-${job.slot}-${job.model}` || !/^\d+-\d+-claude-[a-z0-9-]+$/.test(job.id)) {
    throw new Error('Invalid or repeated job ID');
  }
  receipts.delete(job.id);
  const result = JSON.parse(read(job.id + '.receipt'));
  const model = result.modelUsage?.[job.model];
  if (prompt !== index.promptHash || sha(job.input) !== index.inputHash) return 'input mismatch';
  if (result.is_error || result.stop_reason !== 'end_turn' || result.stop_reason !== index.stop
    || !model || Object.keys(result.modelUsage).length !== 1 || !(model.outputTokens > 0)
    || model.provider !== 'firstParty' || index.provider !== model.provider
    || model.canonicalModel !== index.reported || model.canonicalModel !== job.model) return 'unverified receipt';
  const { observations, required } = JSON.parse(job.input);
  const workIds = new Set(observations.filter(o => o.kind === 'work').map(o => o.id));
  let answer;
  try {
    answer = JSON.parse(result.result.trim().replace(/^```(?:json)?\s*/, '').replace(/\s*```$/, ''));
  } catch {
    return 'malformed response';
  }
  const valid = validateFitAnswer(answer, required.map((_, i) => i + 1), workIds, {
    kind: 'archive', requestedModel: job.model, providerReportedModel: model.canonicalModel,
  });
  if (valid) return 'validated';
  if (Array.isArray(answer?.ratings) && answer.ratings.some(r =>
    Array.isArray(r?.citations) && r.citations.some(id => !workIds.has(id)))) return 'non-work citation';
  return 'invalid ratings';
}

const counts = {};
for (const job of jobs) {
  const status = check(job);
  const group = counts[job.model] ??= {};
  group[status] = (group[status] || 0) + 1;
  if (status !== 'validated') console.log(job.id, status);
}
console.log(JSON.stringify(counts));
