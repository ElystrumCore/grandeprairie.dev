import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {offerOrigin,startBridge} from '../public/builder-offer.js'
const tick=()=>new Promise(resolve=>setImmediate(resolve))
const validOrigin='https://grandeprairie-builder-exchange.elystrumcore.chatgpt.site'
assert.equal(offerOrigin,validOrigin)
function setup({raw='1',opener=true,framed=false,profile={id:42},status='new',existing=false,post,fail=false}={}){
  const calls=[],out=[],els={},listeners={}
  const id=Number(raw),parent=opener?{postMessage:(m,origin)=>out.push({m,origin})}:null
  const win={location:{search:'?request='+raw},self:1,top:framed?2:1,opener:parent,addEventListener:(k,f)=>listeners[k]=f,close(){}}
  const doc={getElementById:k=>els[k]??={hidden:true}}
  const get=(data,status=200)=>Response.json(data,{status})
  async function api(url,opt){
    calls.push({url,opt})
    if(fail)throw Error('offline')
    if(url==='/api/auth/me')return get(profile)
    if(url==='/api/business-requests/'+id && !opt.method)return get({id,status,user_has_interest:existing})
    assert.equal(url,'/api/business-requests/'+id+'/interests')
    assert.equal(opt.method,'POST');return post?post():get({success:true},201)
  }
  startBridge(win,doc,api)
  function send(type='gp-offer-submit',args={}){listeners.message?.({source:parent,origin:validOrigin,data:{type,id,note:'Offer draft',...args}})}
  return {out,els,calls,send,listeners,parent,id,writes:()=>calls.filter(x=>x.opt.method==='POST')}
}
for(const raw of ['1','2','3']){
  test('explicit first-party offer for request '+raw,async()=>{
    const h=setup({raw});await tick()
    assert.deepEqual(h.out,[{m:{type:'gp-offer-ready',id:+raw,status:'ready'},origin:validOrigin}])
    h.send('gp-offer-check');await tick();assert.equal(h.writes().length,0)
    h.send();h.send();await tick();assert.equal(h.writes().length,1)
    assert.deepEqual(h.writes()[0].opt.body,'{"note":"Offer draft"}')
    assert.equal(h.writes()[0].opt.credentials,'same-origin')
    assert.equal(h.out.at(-1).m.status,'submitted')
    h.send();await tick();assert.equal(h.writes().length,1)
    assert.equal(h.out.at(-1).m.status,'existing')
  })
}
test('guest sign-in returns to the original request window, without submitting',async()=>{
  const h=setup({profile:null,raw:'2'});await tick()
  assert.equal(h.out.at(-1).m.status,'guest')
  for(const k of ['google','github']){
    const url=new URL(h.els[k].href,'https://grandeprairie.dev')
    assert.equal(url.pathname,'/api/auth/login');assert.equal(url.searchParams.get('return_to'),'/builder-offer.html?request=2');assert.equal(url.searchParams.get('provider'),k)
  }
  h.send();await tick();assert.equal(h.writes().length,0)
})
test('closed, duplicate, failed check and lost opener cannot trigger an offer',async()=>{
  for(const [config,state] of [[{status:'completed'},'closed'],[{existing:true},'existing'],[{fail:true},'error']]){
    const h=setup(config);await tick();h.send();await tick();assert.equal(h.writes().length,0);assert.equal(h.out.at(-1).m.status,state)
  }
  const h=setup({opener:false});await tick();h.send();await tick();assert.equal(h.writes().length,0);assert.equal(h.els.return.hidden,false)
})
test('requires exact origin, actual opener, and request ID; rejects large notes',async()=>{
  const h=setup();await tick()
  const data={type:'gp-offer-submit',id:1,note:'ok'}
  for(const e of [{origin:'https://other.invalid',source:h.parent,data},{origin:validOrigin,source:{},data},{origin:validOrigin,source:h.parent,data:{...data,id:3}}])h.listeners.message(e)
  h.send('gp-offer-submit',{note:'a'.repeat(1501)});await tick()
  assert.equal(h.writes().length,0)
  for(const config of [{raw:'4'},{raw:'3&request=1'},{framed:true}]){
    const invalid=setup(config);await tick();assert.equal(invalid.calls.length,0)
  }
})
test('maps duplicate, closed, expired auth and write failures truthfully',async()=>{
  for(const [code,body,state] of [[409,{code:'already_interested'},'existing'],[409,{code:'request_closed'},'closed'],[401,{},'guest'],[502,{},'error'],[201,{success:false},'error']]){
    const h=setup({post:()=>Response.json(body,{status:code})});await tick();h.send();await tick();assert.equal(h.out.at(-1).m.status,state)
  }
})
test('no opener connection needed after OAuth to display return guidance',async()=>{
  const h=setup({opener:false});await tick();assert.match(h.els.status.textContent,/signed in/i);assert.equal(h.els.return.hidden,false)
  const html=readFileSync(new URL('../public/builder-offer.html',import.meta.url),'utf8')
  assert.match(html,/Check sign-in/);assert.match(html,/type="module" src="\/builder-offer.js"/)
})
