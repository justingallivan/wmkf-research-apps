// Offline advisory routing only. Dependencies: Ajv 6 and jsdom 29.
// Snapshots must come from a trusted collector, never from the investigator.
const Ajv = require('ajv')
const ajv = new Ajv()
const input = ajv.compile(require('./input.schema.json'))
const answer = ajv.compile(require('./output.schema.json'))
const norm = s => s.normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase()
  .replace(/[^\p{L}\d]+/gu,' ').trim()
const lower = s => s.trim().toLowerCase()
const emails = /[\w.+%'-]+@[\w.-]+\.[a-z]{2,}/gi
const sameName = (a,b) => {
  const x = norm(a).split(' '), y = norm(b).split(' ')
  return x.length >= 2 && x[0] === y[0] && x.at(-1) === y.at(-1)
}
function institution(seed, actual) {
  const words = norm(actual).split(' ')
  return seed.split('/').some(part => {
    const tokens = norm(part).split(' ').filter(t => t.length >= 3 &&
      !['university','institute','the','college','school','department','for','and'].includes(t))
    return tokens.length && tokens.every(t => words.includes(t))
  })
}
function registryMatches(record, id, seed) {
  const name = record?.person?.name
  if (!name || record['orcid-identifier']?.path !== id ||
      !sameName(seed.name, [name['given-names']?.value,name['family-name']?.value].join(' '))) return false
  return record['activities-summary']?.employments?.['affiliation-group']?.some(group =>
    group.summaries.some(item => {
      const job = item['employment-summary']
      return job && !job['end-date'] && institution(seed.affiliation,job.organization.name)
    }))
}
function pageReason(page, url, mail, seed) {
  if (!page || page.url !== url || !page.text) return 'page unavailable'
  const body = lower(page.text).replace(/\s+/g,' ')
  const hits = [...body.matchAll(emails)].filter(m => m[0] === mail)
  if (!hits.length) return 'email absent'
  const words = norm(seed.name).split(' ')
  for (const hit of hits) {
    const near = body.slice(Math.max(0,hit.index-350),hit.index+mail.length+350)
    const tokens = norm(near.replace(emails,' ')).split(' ')
    if (!tokens.some((t,i) => t === words[0] && tokens.slice(i+1,i+5).includes(words.at(-1)))) continue
    if (/\b(emerit\w*|retired|deceased|obituary|in memoriam)\b/i.test(near)) return 'status concern'
    if (near.match(emails).some(m => m !== mail)) return 'other nearby mailbox'
    return null
  }
  return 'name not near email'
}
function route(id, i, a, evidence = {}) {
  const individual = reason => ({group:'individual',reason})
  if (!input(i) || !answer(a) || i.id !== id || a.id !== id) return individual('contract')
  if (a.status === 'deceased') return individual('deceased stop')
  if (!a.email || !a.emailSource || ['hold','reject'].includes(a.action)) return individual('no proposal')
  if (a.flag !== 'HIGH' || a.identity !== 'confirmed' || a.status !== 'active') return individual('confidence or status')
  const mail = lower(a.email)
  const derived = !i.primary ? 'supply' : lower(i.primary) === mail ? 'retain' : 'replace'
  if (derived !== a.action || derived === 'replace') return individual('action conflict or replacement')
  if (mail.match(emails)?.[0] !== mail || /director|office|admin|info|secretar|contact|inquir|support|assistant|^lab$|^team$/.test(mail.split('@')[0]))
    return individual('role or malformed')
  const leads = new Set([...i.addresses,...(i.primary ? [i.primary] : [])].map(lower))
  if (a.leads.length !== leads.size || a.leads.some(l => l.judgment !== 'supported' ||
      lower(l.email) !== mail || !leads.delete(mail))) return individual('contested lead')
  const {seed,retainedEvidence:e} = i
  if (!sameName(seed.name,a.name) || !a.affiliation || !institution(seed.affiliation,a.affiliation) ||
      (e.claimedCurrentInstitution && !institution(e.claimedCurrentInstitution,a.affiliation)) ||
      /\b(emerit\w*|retired|deceased|life fellow)\b/i.test(a.affiliation)) return individual('identity or institution')
  for (const orcid of [e.orcid,e.orcidId]) {
    if (orcid != null && (!/^\d{4}-\d{4}-\d{4}-\d{3}[\dX]$/.test(orcid) ||
        !registryMatches(evidence.record,orcid,seed))) return individual('ORCID unconfirmed')
  }
  const reason = pageReason(evidence.page,a.emailSource,mail,seed)
  return reason ? individual(reason) : {group:derived,reason:'PD confirmation required'}
}
module.exports = {route}
