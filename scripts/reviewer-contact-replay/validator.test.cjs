const test = require('node:test')
const assert = require('node:assert/strict')
const {route} = require('./validator.cjs')
const name = 'Jane Smith', affiliation = 'Example University', email = 'js@example.edu'
const id = 'D1', url = 'https://example.edu/people'
const seed = {name,affiliation,expertiseAreas:[]}
const i = {id,seed,asOf:'2026-12-14',primary:null,addresses:[],identitySignal:'possible',actionSignal:'missing',retainedEvidence:{}}
const a = {id,name,affiliation,identity:'confirmed',action:'supply',email,emailSource:url,
  status:'active',flag:'HIGH',analysis:'match',pdSummary:'match',sources:[],leads:[],calls:1}
const page = {url,text:name+' '+email}
const check = (input={},answer={},source=page) => route(id,{...i,...input},{...a,...answer},{page:source}).group
test('two confirmation groups',()=>{
  assert.equal(check(),'supply')
  assert.equal(check({primary:email.toUpperCase()},{action:'retain',leads:[{email,judgment:'supported',reason:'listed'}]}),'retain')
})
test('unsafe proposals stay individual',()=>{
  for (const args of [
    [{},{action:'retain'}],[{primary:email}],[{primary:'other@example.edu'},{action:'replace'}],
    [{seed:{...seed,affiliation:''}}],[{retainedEvidence:{orcid:'0000-0001-1234-5678'}}],
    [{},{id:'R1'}],[{},{status:'free text'}],[{},{status:'deceased'}],[{},{flag:'REVIEW'}],
    [{},{email:null}],[{},{email:'qtcdirector@example.edu'},{url,text:name+' qtcdirector@example.edu'}],
    [{},{},null],[{},{},{...page,url:url+'/other'}],[{},{},{url,text:name+' x'+email}],
    [{},{},{url,text:email}],[{},{},{url,text:page.text+' other@example.edu'}],
    [{},{},{url,text:page.text+' emeritus'}],[{addresses:[email]}]
  ]) assert.equal(check(...args),'individual',JSON.stringify(args))
})
