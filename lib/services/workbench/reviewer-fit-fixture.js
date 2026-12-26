/**
 * Offline only. A fictional proposal, two frozen work summaries and hand-reviewed
 * answers. Never infer specialty fit from a title, reviewer name or search rank.
 */
const heat = 'doi:10.0000/stage1-fictional';
const light = 'doi:10.0000/new-find';

export const fixtureProposal = {
  title: 'Temperature sensing in layered films',
  excerpt: 'Measure heat transport across interfaces using optical spectra, model measurement uncertainty and test a biodegradable coating in soil.',
  areas: [
    { role: 1, label: 'Heat transport', priority: 'Essential', question: 'Can the measurements isolate heat flow across the film interface?' },
    { role: 2, label: 'Optical thermometry', priority: 'Essential', question: 'Can spectra reliably measure temperature in the film?' },
    { role: 3, label: 'Uncertainty analysis', priority: 'Important', question: 'Does the error model capture correlated measurement noise?' },
    { role: 4, label: 'Soil ecology', priority: 'Complementary', question: 'Can the field design detect ecological effects of the coating?' },
  ],
};

// Presentation only. Keep annotations out of the frozen scoring digest.
export const fixtureSources = {
  1: { quote: 'heat transport across interfaces', rationale: 'An interface specialist can distinguish boundary resistance from heat loss in the film.' },
  2: { quote: 'using optical spectra', rationale: 'The temperature estimate depends on calibrating the optical signal.' },
  3: { quote: 'model measurement uncertainty', rationale: 'Shared measurement errors could change the confidence in the estimates.' },
  4: { quote: 'test a biodegradable coating in soil', rationale: 'A field specialist can check whether the soil experiment detects effects of the coating.' },
};

const records = [
  { id: heat, title: 'Synthetic study of heat transport', year: 2024,
    summary: 'Measured thermal boundary resistance across layered films in a materials physics laboratory.' },
  { id: light, title: 'Synthetic spectroscopy', year: 2025,
    summary: 'Calibrated optical spectra of inorganic thin films against wavelength standards.' },
];

export function fixtureBibliography() {
  return records.map(({ id, title, year }) => ({
    title, year, doi: id.slice(4), authors: ['Evidence Retest'],
  }));
}

export const fixtureAnswers = [
  { role: 1, fit: 'Strong', citations: [heat],
    reason: 'The boundary resistance experiment directly tests heat flow across film interfaces.' },
  { role: 2, fit: 'Supporting', citations: [light],
    reason: 'Spectrometer calibration transfers to this measurement. The paper does not establish temperature calibration.' },
  { role: 3, fit: 'Insufficient evidence', citations: [],
    reason: 'Neither summary describes how the investigator modeled correlated noise.' },
  { role: 4, fit: 'No match', citations: [heat, light],
    reason: 'Both studies focus on physical measurements of inorganic films in the lab. Their methods address a different question from ecological effects in soil.' },
];

export const fitLabels = ['Strong', 'Supporting', 'Insufficient evidence', 'No match'];

// Convert only exact, staff-confirmed records. A different edition, author,
// missing work or additional paper needs a different frozen answer packet.
export function frozenWorks(works, reviewerName) {
  const confirmed = works.filter(w => w.status === 'confirmed');
  if (reviewerName?.trim() !== 'TEST · Evidence Retest' || confirmed.length !== records.length) return null;
  const packet = [];
  for (const record of records) {
    const work = confirmed.find(w => w.workId === record.id);
    const p = work?.publication;
    if (!p || p.title !== record.title || p.year !== record.year || p.authors?.length !== 1
      || p.authors[0] !== 'Evidence Retest' || !p.attribution?.trim() || p.abstract) return null;
    packet.push({ ...record, authors: p.authors, revision: work.revision });
  }
  return packet;
}

// Also used to audit archived answers offline. Source kind is supplied by the
// caller, never by a response or the browser. Reject the entire requested set.
export function validateFitAnswer(answer, roles, workIds, receipt) {
  if (!Array.isArray(roles) || !roles.every(Number.isInteger) || !(workIds instanceof Set)) return null;
  if (receipt !== fixtureReceipt && (receipt?.kind !== 'archive' || typeof receipt.requestedModel !== 'string'
    || !receipt.requestedModel.trim()
    || receipt.providerReportedModel !== receipt.requestedModel)) return null;
  const pending = new Set(roles);
  if (!roles.length || pending.size !== roles.length || !Array.isArray(answer?.ratings)) return null;
  const cells = [];
  for (const row of answer.ratings) {
    if (!row || !pending.delete(row.role) || !fitLabels.includes(row.fit)
      || typeof row.reason !== 'string' || !row.reason.trim() || row.reason.length > 2000
      || !Array.isArray(row.citations) || row.citations.length > 3
      || (!row.citations.length && row.fit !== 'Insufficient evidence')
      || (row.reason.match(/\bE[0-9]+\b/g) || []).some(id => !workIds.has(id))
      || new Set(row.citations).size !== row.citations.length
      || !row.citations.every(id => workIds.has(id))) return null;
    cells.push({ role: row.role, fit: row.fit, citations: row.citations, reason: row.reason.trim() });
  }
  return pending.size === 0 ? cells : null;
}

export const fixtureReceipt = {
  kind: 'fixture', version: 'film-1', requestedModel: null, providerReportedModel: null,
  usage: null, promptVersion: null,
};

// Digest of the Stage 1 synthetic run, request, saved suggestion and reviewer.
// A namesake with identical publications must never inherit this packet.
export const fixtureBinding = '58026bd5c538c68d96c5f19bbbc030f1a7a4010c86ce24f3bfbf4594769351f1';
