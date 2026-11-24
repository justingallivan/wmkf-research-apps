// Offline replay: append verified publication evidence before scoring any arm.
// Usage: node scripts/prepare-reviewer-find-publications.cjs proposal.json literature.json
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {capture, digest} = require('./lib/reviewer-find-replay-input.cjs');
const normalize = s => s.normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();

function authorMatches(name, byline) {
  const [family,given] = byline.split(', ');
  if (!given) return false;
  const person = normalize(name.replace(/^Dr\.\s*/i,''));
  const surname = normalize(family);
  if (!person.endsWith(' '+surname)) return false;
  const expected = person.slice(0,-surname.length-1).split(' ');
  const actual = normalize(given).split(' ');
  return expected.some(t => t.length > 1) && expected.every((t,i) =>
    t.length === 1 ? actual[i]?.startsWith(t) : actual[i] === t);
}

function preparePublications(original, literature) {
  const p = structuredClone(original), slots = capture(p,'find');
  assert.equal(literature.proposal,p.id);
  assert(literature.roles.length === p.required.length && literature.roles.every((r,i)=>r.role===p.required[i]), 'Rubric mismatch');
  assert.equal(literature.slots.length,slots.length);
  for (const [i,slot] of slots.entries()) {
    const data=literature.slots[i];assert.equal(data.id,slot.id);
    const facts=slot.packet.observations;
    const add=(kind,value,source)=>{
      const id='publication-'+digest([slot.id,kind,value,source]);
      if(!facts.some(f=>f.id===id))facts.push({id,kind,value,source,person:slot.packet.person,date:p.cutoff});
    };
    const identity = facts.filter(f => f.kind === 'identity');
    const matched = identity.length > 0 && identity.every(f => f.value === 'matched' && f.person === slot.packet.person);
    for(const paper of data.papers) {
      if(!matched || !paper.authors.some(a=>authorMatches(slot.name,a)))continue;
      if(paper.work) {
        add('work',paper.work,paper.url);
        for(const role of literature.roles){
          if(role.terms.some(t=>(' '+normalize(paper.work)+' ').includes(' '+normalize(t)+' ')))add('work',role.role,paper.url);
        }
      }
      for(const investigator of literature.investigators){
        if(paper.authors.some(a=>investigator.aliases.some(n=>authorMatches(n,a)))) {
          add('conflict','Published coauthorship with '+investigator.name+'; staff review required. '+paper.title,paper.url);
        }
      }
    }
    p.packetDigests[slot.id]=digest(slot.packet);
  }
  p.responses={};
  return p;
}
if(require.main===module){
  const [p,l]=process.argv.slice(2).map(f=>JSON.parse(fs.readFileSync(f)));
  process.stdout.write(JSON.stringify(preparePublications(p,l)));
}
module.exports={preparePublications,authorMatches};
