/** Sequential Stage 0 A/A experiment. Records contain only fixed labels and numeric observations. */
const METRICS = ['full_list_total', 'relist_total'];
const FLAGS = ['BOARD_WRITEUP_SCHEMA_READY', 'SITE_VISIT_MATERIALS_BACKGROUND_SCHEMA_READY'];
const PROJECTION_FLAGS = [
  'GUARDED_REOPEN_SCHEMA_READY', 'FINAL_WRITEUP_SCHEMA_READY',
  'REQUEST_DOCUMENT_EXPLICIT_ACTOR_SCHEMA_READY', 'POST_PRESENTATION_MATERIALS_SCHEMA_READY',
];
// These flags affect the columns fetched only when at least one registry reader is enabled.
function requiredFlags(flags) {
  return FLAGS.some(key => flags?.[key] === 'on') ? [...FLAGS, ...PROJECTION_FLAGS] : FLAGS;
}
const GUID = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const ALIASES = 'ABCDE';
const SPANS = ['scope_lookup', 'bucket_lookup', 'active_walk', 'archive_a', 'archive_b', 'archive_c', 'filtering', 'board_refs'];
const COUNTS = ['graphCalls', 'dataverseCalls', 'tokenCalls', 'retryAttempts', 'successes', 'archiveRootMisses', 'otherArchive404', 'unexpectedErrors', 'throttles', 'boardReads', 'filterReads'];
function finite(n) { return Number.isFinite(n) && n >= 0; }
function cohort(ids) {
  if (!Array.isArray(ids) || ids.length !== 5 || !ids.every(id => typeof id === 'string' && GUID.test(id))) throw Error('cohort');
  const normalized = ids.map(id => id.toLowerCase());
  if (new Set(normalized).size !== 5) throw Error('cohort');
  return normalized;
}
function preflight(input, env, target, sha, today) {
  if (input.approvedSha !== sha || !/^[a-f0-9]{40}$/.test(sha) || input.approvedDateUtc !== today ||
      input.staffAuthorizedJ27Research !== true || !GUID.test(input.approvedTenantId) ||
      env.DYNAMICS_TENANT_ID?.toLowerCase() !== input.approvedTenantId.toLowerCase()) throw Error('approval');
  const origin = new URL(env.DYNAMICS_URL);
  if (origin.port || origin.protocol !== 'https:' || origin.origin !== env.DYNAMICS_URL ||
      target.deployment !== 'local' || (env.VERCEL_ENV && env.VERCEL_ENV !== 'development') ||
      target.dataverse !== 'production' || target.site !== 'akoyago-shared' ||
      env.DATAVERSE_TARGET_INTERLOCK !== 'on' || env.DATAVERSE_ALLOW_PROD_READS !== 'yes' ||
      env.DATAVERSE_PROD_WRITE_ACK !== undefined || env.DATAVERSE_REHEARSAL_GRANT !== undefined) throw Error('target');
  for (const key of requiredFlags(input.productionFlags)) {
    const expected = input.productionFlags?.[key];
    if (!['on', 'off', 'unset'].includes(expected) || (env[key] ?? 'unset') !== expected || env[key] === 'unset') throw Error('schema');
  }
  return cohort(input.ids);
}
function summarize(a, b) {
  const batches = [a, b].map(samples => {
    const values = samples.filter(finite).sort((x, y) => x - y);
    return { count: values.length, medianMs: values.length === 5 ? values[2] : null, maxMs: values.length ? Math.max(...values) : null };
  });
  const [m1, m2] = batches.map(batch => batch.medianMs);
  const complete = m1 !== null && m2 !== null;
  const noiseMs = complete ? Math.abs(m1 - m2) : null;
  const limitMs = complete ? Math.max(150, .10 * Math.min(m1, m2)) : null;
  return { batches, noiseMs, limitMs, pass: complete && noiseMs <= limitMs };
}
function publicSample(sample) {
  const record = { ms: finite(sample.ms) ? sample.ms : null };
  for (const [field, keys] of [['stats', COUNTS], ['spans', SPANS]]) {
    record[field] = Object.fromEntries(keys.filter(key => finite(sample[field]?.[key])).map(key => [key, sample[field][key]]));
  }
  return record;
}
async function runBaseline(ids, read, { allowRepeat = true, confirmRepeat = () => true } = {}) {
  ids = cohort(ids);
  const results = ids.map((_, i) => ({
    alias: ALIASES[i], ...Object.fromEntries(METRICS.map(metric => [metric, { attempts: [], effectiveNoiseMs: null }]))
  }));
  let rotation = 0;
  async function round(phase, attempt, batch, selected, accept) {
    for (let offset = 0; offset < ids.length; offset++) {
      const i = (rotation + offset) % ids.length;
      for (const metric of METRICS) {
        if (!selected(i, metric)) continue;
        const sample = await read({ id: ids[i], alias: ALIASES[i], metric, phase, attempt, batch });
        accept(i, metric, sample);
      }
    }
    rotation++;
  }
  for (const phase of ['first_pass', 'warmup']) {
    await round(phase, 0, 0, () => true, (i, metric, sample) => { results[i][metric][phase] = publicSample(sample); });
  }
  for (let attempt = 1; attempt <= (allowRepeat ? 2 : 1); attempt++) {
    const pairs = results.map(() => Object.fromEntries(METRICS.map(metric => [metric, [[], []]])));
    const selected = (i, metric) => results[i][metric].effectiveNoiseMs === null;
    if (!results.some((_, i) => METRICS.some(metric => selected(i, metric)))) break;
    if (attempt === 2 && !await confirmRepeat(results)) break;
    for (let batch = 0; batch < 2; batch++) {
      for (let rep = 0; rep < 5; rep++) {
        await round('sample', attempt, batch, selected, (i, metric, s) => pairs[i][metric][batch].push(s));
      }
    }
    for (let i = 0; i < ids.length; i++) {
      for (const metric of METRICS) {
        if (!selected(i, metric)) continue;
        const pair = pairs[i][metric];
        const summary = summarize(...pair.map(batch => batch.map(s => s.ms)));
        const samples = pair.flat();
        const equivalent = samples.every(s => typeof s.digest === 'string' && s.digest && s.digest === samples[0].digest);
        const record = results[i][metric];
        const reason = !equivalent ? 'content_changed_or_unknown' : summary.noiseMs === null ? 'incomplete' : !summary.pass ? 'noise' : null;
        record.attempts.push({ ...summary, pass: !reason, reason, observations: pair.map(batch => batch.map(publicSample)) });
        const noises = record.attempts.map(a => a.noiseMs);
        if (!reason && noises.every(finite)) record.effectiveNoiseMs = Math.max(...noises);
        record.exclusion = record.effectiveNoiseMs !== null ? null : reason || 'initial_noise_unavailable';
      }
    }
  }
  const metrics = {};
  for (const metric of METRICS) {
    const stable = results.filter(row => row[metric].effectiveNoiseMs !== null).length;
    metrics[metric] = { stable, status: stable >= 4 ? 'pass' : 'inconclusive' };
  }
  return { results, metrics };
}
module.exports = { cohort, preflight, summarize, runBaseline, publicSample, COUNTS, FLAGS, PROJECTION_FLAGS, requiredFlags, GUID };
