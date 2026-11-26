// Offline writes only. Uses the baseline Find service for the first arm and adds
// a source-directed retrieval pass for the second arm. Seal outputs before scoring.
const fs = require('node:fs'),
  path = require('node:path'),
  crypto = require('node:crypto');
const {
  AsyncLocalStorage
} = require('node:async_hooks');
const assert = require('node:assert/strict');
const {
  OpenAlexService
} = require('../lib/services/openalex-service');
const {
  SerpContactService
} = require('../lib/services/serp-contact-service');
const {
  lookupFindProfile,
  applyFindMailboxReview,
  mailboxReviewReason
} = require('../lib/services/contact-enrichment/find-mailbox');
const {
  applyOwnedFindProfile
} = require('../lib/services/contact-enrichment/find-profile-ownership');
const {
  safeFetchInstitutionPage
} = require('../lib/utils/safe-fetch');
const {
  getCandidateEmailReadiness,
  mergeEnrichment
} = require('../shared/components/reviewers/reviewer-search-logic');
const {
  strongInstitutionDisplayMatch
} = require('../lib/services/contact-enrichment/domain-evidence');
const {
  recoverContact
} = require('./lib/find-retrieval-trial.cjs');
const directory = process.argv[2],
  mode = process.argv[3];
assert(['live', 'frozen', 'independent'].includes(mode));
const read = f => JSON.parse(fs.readFileSync(f)),
  hash = x => crypto.createHash('sha256').update(x).digest('hex');
const save = (f, v) => {
  fs.writeFileSync(f + '.part', JSON.stringify(v));
  fs.renameSync(f + '.part', f);
};
const history = new Map(read(path.resolve(directory, '../d26-contact-policy/results.json')).map(r => [r.proposal + '-' + r.slot, r]));
const manifest = read(path.join(directory, 'manifest.json')),
  ctx = new AsyncLocalStorage(),
  pending = new Map();
const sourceSeal = mode === 'independent' ? read(path.join(directory, 'live-seal.json')) : null;
const sourceRows = new Map(sourceSeal?.hashes || []);
const fingerprint = hash(JSON.stringify([sourceSeal, mode, process.version, hash(fs.readFileSync(__filename)), manifest]));
const dest = path.join(directory, mode);
fs.mkdirSync(dest, {
  recursive: true
});
const creds = {
  serpApiKey: process.env.SERP_API_KEY
};
assert(creds.serpApiKey);
async function cached(kind, key, fetcher) {
  const file = path.join(directory, 'caches', mode + '-' + kind + '-' + hash(key) + '.json');
  if (fs.existsSync(file)) return read(file);
  if (!pending.has(file)) pending.set(file, (async () => {
    const val = await fetcher();
    save(file, val);
    return val;
  })().finally(() => pending.delete(file)));
  return pending.get(file);
}
const actualSearch = SerpContactService.searchOrganicResults.bind(SerpContactService);
SerpContactService.searchOrganicResults = (q, key, opt) => cached('serp', q + '|' + opt.limit, () => actualSearch(q, key, opt));
const actualOrg = OpenAlexService.searchInstitutions.bind(OpenAlexService);
OpenAlexService.searchInstitutions = async (q, opt) => {
  const rows = await cached('oa', q + '|' + opt.limit, () => actualOrg(q, opt));
  ctx.getStore().push(...rows.filter(i => i.domain && strongInstitutionDisplayMatch(q, i.displayName)));
  return rows;
};
const providers = {
  async registry(domain, signal) {
    return cached('ror', domain, async () => {
      const u = new URL('https://api.ror.org/v2/organizations');
      u.searchParams.set('query.advanced', 'domains:"' + domain + '"');
      const r = await fetch(u, {
        signal,
        headers: process.env.ROR_CLIENT_ID ? {
          'Client-Id': process.env.ROR_CLIENT_ID
        } : {}
      });
      if (!r.ok) throw Error('ROR ' + r.status);
      const j = await r.json();
      return j.items.map(({
        id,
        status,
        names,
        links
      }) => ({
        id,
        status,
        names,
        links
      }));
    });
  },
  search(q, signal) {
    return SerpContactService.searchOrganicResults(q, creds.serpApiKey, {
      limit: 6,
      signal
    });
  },
  async page(url, domain, signal) {
    return cached('page', domain + '|' + url, async () => {
      const observedAt = new Date().toISOString();
      let p;
      try {
        p = await safeFetchInstitutionPage(url, {
          allowedDomain: domain,
          signal,
          timeoutMs: 4000
        });
      } catch {
        if (signal.aborted) throw signal.reason;
        p = {
          ok: false,
          status: 'fetch_failed',
          finalUrl: url
        };
      }
      return {
        ...p,
        observedAt,
        hash: p.ok ? hash(p.text) : null
      };
    });
  }
};
function project(candidate, contact) {
  const [c] = mergeEnrichment([candidate], [{
    ...candidate,
    contactEnrichment: contact
  }]);
  return {
    primary: c.email || null,
    action: getCandidateEmailReadiness(c).action,
    holds: Object.fromEntries(['manualContactFields', 'addressChoice', 'addressTrustReceipt', 'needsIdentification', 'verificationStatus', 'identityStatus', 'eligibilityStatus', 'hasCoauthorCOI', 'hasInstitutionCOI', 'institutionCOIDetails', 'addressConflictPending', 'addressVerificationRequired', 'conflictRecordUnavailable'].map(k => [k, c[k] ?? null]))
  };
}
async function one(file) {
  const out = path.join(dest, file);
  const input = fs.readFileSync(path.join(directory, 'inputs', file));
  assert.equal(hash(input), manifest.contactInputs[file]);
  const row = JSON.parse(input);
  assert.equal(file, row.n + '-' + row.id + '.json');
  if (fs.existsSync(out)) {
    const prev = read(out);
    assert.equal(prev.fingerprint, fingerprint);
    assert.equal(prev.slot, row.id);
    assert.equal(prev.proposal, row.n);
    return;
  }
  const original = row.contact || {
    tierResults: {}
  };
  const cand = row.candidate || {
    name: row.name,
    suggestedInstitution: row.institution,
    verified: false,
    identityStatus: 'unresolved',
    needsIdentification: true
  };
  let before;
  let institutions;
  const deadlineAt = Date.now() + 18000;
  if (sourceSeal) {
    const bytes = fs.readFileSync(path.join(directory, 'live', file));
    assert.equal(hash(bytes), sourceRows.get(file));
    const saved = JSON.parse(bytes);
    assert.equal(saved.fingerprint, sourceSeal.fingerprint);
    assert.equal(saved.proposal, row.n);
    assert.equal(saved.slot, row.id);
    before = saved.baseline;
    institutions = saved.baselineInstitutions;
  } else {
    before = await baseline(row, cand, original, deadlineAt);
    institutions = ctx.getStore();
  }
  const started = Date.now();
  const availableMs = sourceSeal ? 18000 : Math.max(1, deadlineAt - started);
  const recovery = await recoverContact(row, before, institutions, providers, AbortSignal.timeout(availableMs));
  const elapsedMs = Date.now() - started;
  let after = before;
  if (recovery.profile) {
    const newContact = structuredClone(original);
    if (applyOwnedFindProfile(cand, newContact, recovery)) after = {
      ...before,
      ...project(cand, newContact)
    };
  }
  assert.deepEqual(before.holds, after.holds);
  save(out, {
    fingerprint,
    proposal: row.n,
    slot: row.id,
    name: row.name,
    baseline: before,
    treatment: after,
    recovery,
    availableMs, elapsedMs,
    baselineInstitutions: institutions
  });
}
async function baseline(row, cand, original, deadlineAt) {
  const ce = structuredClone(original),
    prior = history.get(row.n + '-' + row.id);
  let review = original.tierResults?.find_mailbox,
    reason = mailboxReviewReason(cand, original);
  const pageTrace = [];
  const options = {
    credentials: creds,
    deadlineAt,
    fetchPage: async (url, {
      allowedDomain,
      signal
    }) => {
      const page = await providers.page(url, allowedDomain, signal);
      pageTrace.push({
        url,
        finalUrl: page.finalUrl,
        status: page.status,
        hash: page.hash,
        domain: allowedDomain,
        observedAt: page.observedAt
      });
      return page;
    }
  };
  const search = reason === 'search_ownership';
  const lookup = search || !original.email && !review;
  if (lookup) {
    if (mode === 'live') {
      review = await lookupFindProfile(cand, {
        ...options,
        ownershipCheck: search,
        expectedEmail: search ? original.email : null,
        profileUrls: search ? [original.facultyPageUrl, original.emailEvidence?.sourceUrl] : []
      });
    } else {
      const saved = prior.review;
      review = saved?.email ? {
        profile: saved,
        status: 'profile_found',
        pages: [saved.sourceUrl]
      } : structuredClone(saved || {
        pages: []
      });
      const approved = read(path.resolve(directory, '../d26-find-ownership-blind/decisions.json')).find(r => r.slot === row.id && r.proposal === row.n);
      if (approved.promoted) review = {
        ...review,
        profile: {
          email: approved.primary,
          ownershipProof: approved.proof,
          sourceUrl: approved.source,
          checkedAt: '2026-11-25'
        }
      };
    }
    if (search) applyFindMailboxReview(cand, ce, {
      ...structuredClone(review),
      reason,
      previousEmail: ce.email
    });else if (!applyOwnedFindProfile(cand, ce, review) && review.profile) ce.tierResults.find_mailbox = {
      ...review,
      reason: 'missing_address'
    };
  }
  return {
    ...project(cand, ce),
    pageTrace,
    pages: review?.pages || [],
    profile: review?.profile,
    disposition: ce.tierResults?.find_mailbox?.disposition,
    status: review?.status
  };
}
async function main() {
  if (mode === 'live') {
    const u = new URL('https://api.openalex.org/rate-limit');
    u.searchParams.set('api_key', process.env.OPENALEX_API_KEY);
    const r = await fetch(u);
    const b = (await r.json()).rate_limit;
    assert(r.ok && b.endpoint_costs_usd.search === 0.001 &&
      b.daily_remaining_usd + b.prepaid_remaining_usd >= 0.35, 'Insufficient OpenAlex credit or unexpected pricing');
    // Reserve each institution request, including retries, before issuing it.
    const meter = path.join(directory, 'live-openalex-attempts.log');
    let attempts = fs.existsSync(meter) ? fs.readFileSync(meter, 'utf8').trim().split(/\n/).filter(Boolean).length : 0;
    const fetchRemote = globalThis.fetch;
    globalThis.fetch = (resource, options) => {
      const url = new URL(resource.url || resource);
      if (url.hostname === 'api.openalex.org') {
        assert(url.pathname === '/institutions' && url.searchParams.has('search') && !url.searchParams.has('rerank'), 'Unexpected OpenAlex endpoint');
        assert(attempts < 10000, 'OpenAlex replay reached its cumulative $10 ceiling');
        attempts++;
        fs.appendFileSync(meter, new Date().toISOString() + '\n');
      }
      return fetchRemote(resource, options);
    };
  }
  const files = Object.keys(manifest.contactInputs);
  assert.equal(files.length, 291);
  let cursor = 0;
  async function worker() {
    while (cursor < files.length) {
      const f = files[cursor++];
      await ctx.run([], () => one(f));
    }
  }
  await Promise.all(Array.from({
    length: 5
  }, worker));
  assert.deepEqual(fs.readdirSync(dest).sort(), files.slice().sort());
  const hashes = files.map(f => [f, hash(fs.readFileSync(path.join(dest, f)))]);
  save(path.join(directory, mode + '-seal.json'), {
    fingerprint,
    finished: new Date().toISOString(),
    hashes
  });
}
main().catch(e => {
  console.error(e.name, e.message.replace(/(api_key=)[^\s&]+/g, '$1[removed]'));
  process.exitCode = 1;
});
