// Bundle with esbuild --bundle --platform=node --packages=external. No providers.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { findOwnedProfileEmail, applyOwnedFindProfile } = require('../lib/services/contact-enrichment/find-profile-ownership');
const { findDirectoryEntry } = require('./lib/find-directory-entry-trial.cjs');
const { project } = require('./lib/find-replay-contact-decision.cjs');

const root = process.argv[2];
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
function read(file, digest) {
  const bytes = fs.readFileSync(path.join(root, file));
  if (digest) assert.equal(hash(bytes), digest, file);
  return JSON.parse(bytes);
}
const manifest = read('manifest.json');
const source = read('independent-seal.json');
const fingerprint = hash(JSON.stringify([source, hash(fs.readFileSync(__filename))]));
const dest = path.join(root, 'parser');
assert.equal(source.hashes.length, 291);
assert.deepEqual(source.hashes.map(([name]) => name).sort(), Object.keys(manifest.contactInputs).sort());
fs.mkdirSync(dest, { recursive: true });
const hashes = [];
for (const [file, digest] of source.hashes) {
  const row = read('independent/' + file, digest);
  const input = read('inputs/' + file, manifest.contactInputs[file]);
  assert.equal(row.slot, input.id);
  assert.equal(row.proposal, input.n);
  assert.equal(row.fingerprint, source.fingerprint);
  const candidate = input.candidate || { name: input.name, suggestedInstitution: input.institution,
    verified: false, needsIdentification: true, identityStatus: 'unresolved' };
  const expected = input.contact?.email || row.baseline.profile?.email || null;
  let original, revised;
  for (const page of row.recovery.pages.filter(p => p.hash)) {
    const key = hash(page.domain + '|' + page.url);
    const cache = read('caches/independent-page-' + key + '.json');
    assert.equal(hash(cache.text), page.hash);
    assert.equal(cache.finalUrl, page.finalUrl);
    const args = [candidate, cache.text, page.finalUrl, page.domain, expected];
    const proof = findOwnedProfileEmail(...args);
    original ||= proof;
    revised ||= proof || findDirectoryEntry(...args);
  }
  assert.equal(original?.email, row.recovery.profile?.email, 'Control email: ' + file);
  assert.equal(original?.sourceUrl, row.recovery.profile?.sourceUrl, 'Control page: ' + file);
  function decision(proof) {
    const contact = structuredClone(input.contact || { tierResults: {} });
    if (!proof || !applyOwnedFindProfile(candidate, contact, {profile: proof})) return row.baseline;
    return { ...row.baseline, ...project(candidate, contact) };
  }
  assert.deepEqual(decision(original), row.treatment);
  const result = { ...row, fingerprint, treatment: decision(revised), recovery: { ...row.recovery } };
  assert.deepEqual(result.treatment.holds, row.treatment.holds);
  if (revised) Object.assign(result.recovery, { status: 'found', profile: revised });
  const bytes = JSON.stringify(result);
  fs.writeFileSync(path.join(dest, file), bytes);
  hashes.push([file, hash(bytes)]);
}
assert.equal(fs.readdirSync(dest).length, 291);
fs.writeFileSync(path.join(root, 'parser-seal.json'), JSON.stringify({ fingerprint, hashes, finished: new Date().toISOString() }));
