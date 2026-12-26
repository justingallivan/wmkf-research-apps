/**
 * Private offline replay. Only the local test runner installs a verified bundle.
 * Archive data, model selection and bindings are never accepted from HTTP.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import { createHash } from 'node:crypto';

// Retrospective pin over all 42 jobs, including the two rejected receipts.
// Recreate from the original inputs and receipts with check-reviewer-fit-archive.
const bundleHash = 'ae8d2a764caa1dac8931513d221a480cc717d8e6cf02e5fe9d905637e926d5c8';
const replay = new AsyncLocalStorage();

export function verifyFitBundle(text) {
  if (createHash('sha256').update(text).digest('hex') !== bundleHash) {
    throw new Error('D26 archive differs from the reviewed input and response manifest.');
  }
}

function localId(key) {
  const h = createHash('sha256').update('offline-d26:' + key).digest('hex');
  return [h.slice(0, 8), h.slice(8, 12), '4' + h.slice(13, 16), '8' + h.slice(17, 20), h.slice(20, 32)].join('-');
}

export function withFitArchive(text, run) {
  if (process.env.NODE_ENV !== 'test') throw new Error('Offline tests only');
  verifyFitBundle(text);
  const cases = new Map();
  const targets = [];
  for (const entry of JSON.parse(text)) {
    if (entry.status !== 'validated') continue;
    const { request, slot, receipt, name, required, packet, ratings } = entry;
    // Distinct local request/run namespaces prevent cross-model confirmations,
    // PD edits or proposal judgments from entering the other comparison arm.
    const key = request + '-' + receipt.requestedModel;
    const target = {
      requestId: localId('request-' + key), run: localId('run-' + key),
      suggestionId: localId('suggestion-' + receipt.version), reviewerId: localId('person-' + request + '-' + slot),
      reviewerName: 'TEST · ' + name,
    };
    const proposal = {
      title: 'D26 ' + request, excerpt: 'Archived specialty questions',
      areas: required.map((question, i) => ({ role: i + 1, question, label: 'Specialty ' + (i + 1) })),
    };
    cases.set(target.suggestionId, { ...target, packet, receipt, ratings, proposal });
    targets.push({ ...target, request, slot, model: receipt.requestedModel });
  }
  return replay.run(cases, () => run(targets));
}

export function archivedFit(scope) {
  const match = replay.getStore()?.get(scope.suggestion);
  if (!match || match.run !== scope.run || match.requestId !== scope.request
    || match.reviewerId !== scope.reviewer || match.reviewerName !== scope.reviewerName) return null;
  return match;
}
