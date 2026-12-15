// node replay.cjs ARCHIVE SNAPSHOTS > decisions.json
// SNAPSHOTS contains urls (approved exact URL -> HTML filename) and public ORCID records keyed by ID.
const {readFileSync} = require('node:fs')
const {join} = require('node:path')
const {JSDOM} = require('jsdom')
const {route} = require('./validator.cjs')
const [archive,dir] = process.argv.slice(2)
const read = (...parts) => JSON.parse(readFileSync(join(...parts),'utf8'))
const urls = read(dir,'urls')
function snapshot(url) {
  const file = urls[url]
  if (!file || !/^[ad][DR]\d+$/.test(file)) return
  const dom = new JSDOM(readFileSync(join(dir,file)))
  const doc = dom.window.document
  doc.querySelectorAll('script,style,noscript,template').forEach(el => el.remove())
  doc.querySelectorAll('div,section,p,li,br,td,tr,h1,h2,h3,a,span').forEach(el => {
    el.before(' ')
    el.after(' ')
  })
  const text = doc.body.textContent
  dom.window.close()
  return {url,text}
}
const rows = []
for (const [folder,prefix,count] of [['d','D',26],['d','R',50],['a','R',60]]) {
  for (let j=1;j<=count;j++) {
    const id = prefix+j
    let result
    try {
      const i = read(archive,folder,'inputs',id+'.json')
      const a = read(archive,folder,'answers',id+'.json')
      const o = i.retainedEvidence?.orcid || i.retainedEvidence?.orcidId
      const evidence = {}
      if (/^\d{4}-\d{4}-\d{4}-\d{3}[\dX]$/.test(o)) {
        try { evidence.record = read(dir,o) } catch { /* unavailable */ }
      }
      if (a.flag === 'HIGH') {
        try { evidence.page = snapshot(a.emailSource) } catch { /* unavailable */ }
      }
      result = route(id,i,a,evidence)
    } catch { result = {group:'individual',reason:'invalid packet or snapshot'} }
    rows.push({case:folder+id,...result})
  }
}
console.log(JSON.stringify(rows,null,2))
