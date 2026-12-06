// Run with Node 22.13+ and npm ci: node --test tests/business-interest-handler.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

// Exercise the actual Pages Function with the real schema. Only the D1 driver
// and outgoing webhook are replaced; no test touches a remote system.
const { outputFiles } = await build({
  entryPoints: [fileURLToPath(new URL('../functions/api/business-requests/[id]/interests.ts', import.meta.url))],
  bundle: true, write: false, format: 'esm', platform: 'node'
})
const { onRequestPost } = await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64'))

function fixture(t) {
  const sqlite = new DatabaseSync(':memory:')
  sqlite.exec(readFileSync(new URL('../db/schema.sql', import.meta.url), 'utf8'))
  sqlite.exec("INSERT INTO profiles(id, name, username) VALUES (7,'Test Builder','builder7');")
  for(const id of [1,2,3]) sqlite.prepare('INSERT INTO business_requests(id,business_name,problem,category) VALUES(?,?,?,?)').run(id,'Test business '+id,'Test request','test')
  const env = {SLACK_WEBHOOK_URL: 'https://example.invalid/test', DB:{
    prepare(sql) {
      const stmt=sqlite.prepare(sql)
      return {bind(...args) {
        return {
          first: () => stmt.get(...args),
          run: () => ({meta:{changes:stmt.run(...args).changes}}),
          batch: () => /^SELECT/.test(sql) ? {results:stmt.all(...args)} : {meta:{changes:stmt.run(...args).changes}},
        }
      }}
    },
    batch(statements) {
      sqlite.exec('BEGIN IMMEDIATE')
      try {const results=statements.map(s => s.batch()); sqlite.exec('COMMIT'); return results}
      catch(e) {sqlite.exec('ROLLBACK'); throw e}
    }
  }}
  const webhook=t.mock.method(globalThis,'fetch',async()=>new Response('ok'))
  t.after(()=>sqlite.close())
  function post(id,body,{user={profileId:7},type='application/json'}={}) {
    return onRequestPost({env,data:{user},params:{id:String(id)},request:new Request('https://example.invalid/request',{
      method:'POST',body,headers:{'Content-Type':type}
    })})
  }
  const count=(table)=>sqlite.prepare('SELECT COUNT(*) AS n FROM '+table).get().n
  return {sqlite,post,count,webhook}
}
test('each valid offer is linked to the signed-in profile and the intended business',async(t)=>{
  const {sqlite,post,count,webhook}=fixture(t)
  for(const id of [1,2,3]){
    assert.equal((await post(id,JSON.stringify({note:'Request '+id,profileId:999}))).status,201)
    const saved=sqlite.prepare('SELECT profile_id,note FROM business_request_interests WHERE business_request_id=?').get(id)
    assert.equal(saved.profile_id,7);assert.equal(saved.note,'Request '+id)
  }
  for(const table of ['business_request_interests','activity','community_signals','community_relationships'])assert.equal(count(table),3)
  assert.equal(webhook.mock.callCount(),3)
})
test('overlapping submissions only create and notify once',async(t)=>{
  const {post,count,webhook}=fixture(t)
  const results=await Promise.all([post(1,'{"note":"first"}'),post(1,'{"note":"retry"}')])
  assert.deepEqual(results.map(r=>r.status).sort(),[201,409]);assert.equal((await results.find(r=>r.status===409).json()).code,'already_interested')
  assert.equal(count('business_request_interests'),1);assert.equal(count('activity'),1);assert.equal(webhook.mock.callCount(),1)
})
test('closed or missing requests produce no records or notifications',async(t)=>{
  const {sqlite,post,count,webhook}=fixture(t)
  sqlite.exec("UPDATE business_requests SET status='completed' WHERE id=2")
  const closed=await post(2,'{}');assert.equal(closed.status,409);assert.equal((await closed.json()).code,'request_closed')
  assert.equal((await post(98,'{}')).status,404);assert.equal(count('business_request_interests'),0);assert.equal(webhook.mock.callCount(),0)
})
test('guests, invalid ids and malformed notes are refused before insertion',async(t)=>{
  const {post,count}=fixture(t)
  assert.equal((await post(3,'{}',{user:null})).status,401)
  for(const id of ['bad','-2','1.5'])assert.equal((await post(id,'{}')).status,400)
  for(const value of ['{','[]','null','"note"','{"note":null}','{"note":3}',JSON.stringify({note:'a'.repeat(1501)})])assert.equal((await post(3,value)).status,400)
  assert.equal((await post(3,'{}',{type:'text/plain'})).status,400);assert.equal(count('business_request_interests'),0)
})
test('an optional empty note and a 1500-character note are accepted',async(t)=>{
  const {post}=fixture(t)
  assert.equal((await post(1,'{}')).status,201)
  assert.equal((await post(2,JSON.stringify({note:'x'.repeat(1500)}))).status,201)
})
