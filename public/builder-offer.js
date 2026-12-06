// This top-level window uses the existing first-party session. No user info, cookies or
// login tokens are sent to the opener. Its only write follows an explicit submit message.
export const offerOrigin = 'https://grandeprairie-builder-exchange.elystrumcore.chatgpt.site'
const names = {1:'Prairie Mechanical Ltd', 2:'Northern Grounds Coffee', 3:'GP Grain Co-op'}
export function startBridge(win, doc, api) {
  const el = (id) => doc.getElementById(id)
  const params = new URLSearchParams(win.location.search)
  const raw = params.get('request')
  if (win.self !== win.top || params.getAll('request').length !== 1 || !/^[123]$/.test(raw)) {
    el('status').textContent = 'Open this window from one of the three business request pages.'
    return
  }
  const id = Number(raw)
  const path = '/api/business-requests/' + id
  const opener = win.opener
  let busy = false, terminal = false, checking
  el('business').textContent = names[id]
  el('original').href = '/business/' + id
  el('original').hidden = false
  if (opener) {el('close').hidden = false; el('close').onclick = () => opener.focus()}
  const back = '/builder-offer.html?request=' + id
  for (const provider of ['github','google']) el(provider).href = '/api/auth/login?' + new URLSearchParams({return_to:back,provider})
  const labels = {
    guest:'Sign in to attach your offer to your builder profile.',
    ready:'You’re signed in. Return to the request tab to review your note and submit your offer.',
    existing:'You already have an offer on this request.',
    submitted:'Your offer was submitted.',
    closed:'This request is no longer accepting offers.',
    error:'We couldn’t confirm your offer status. Return to the request and check again.'
  }
  function emit(type, status) {
    el('status').textContent = labels[status]
    el('providers').hidden = status !== 'guest'
    el('return').hidden = !['ready','existing','submitted'].includes(status)
    if (opener && !opener.closed) opener.postMessage({type,id,status},offerOrigin)
  }
  async function read() {
    const opts = {credentials:'same-origin',cache:'no-store'}
    const [auth, details] = await Promise.all([api('/api/auth/me',opts),api(path,opts)])
    if (details.status === 404||details.status === 410) return 'closed'
    if (!details.ok || (!auth.ok && auth.status!==401)) return 'error'
    const req = await details.json()
    if (!req || Number(req.id)!==id || typeof req.status !== 'string') return 'error'
    if (req.status === 'completed' || req.status === 'closed') return 'closed'
    if (auth.status===401 || !(await auth.json())?.id) return 'guest'
    if (terminal || req.user_has_interest) return 'existing'
    return 'ready'
  }
  async function check() {
    if (checking || busy) return
    checking = true
    let state
    try {state=await read()} catch {state='error'} finally {checking=false}
    if (!busy) emit('gp-offer-ready',state)
  }
  async function submit(note) {
    if (busy) return
    if (typeof note!=='string' || note.length>1500) {emit('gp-offer-result','error');return}
    busy=true
    let state
    try{
      state=await read()
      if(state==='ready'){
        const response=await api(path+'/interests',{method:'POST',credentials:'same-origin',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify({note:note.trim()})})
        if(response.status===201 && (await response.json())?.success===true){terminal=true;state='submitted'}
        else if(response.status===409){
          const conflict=await response.json()
          if(conflict.code==='already_interested')state='existing'
          else if(conflict.code==='request_closed')state='closed'
          else {state=await read();if(state==='ready')state='error'}
        }
        else if(response.status===401)state='guest'
        else if(response.status===404 || response.status===410)state='closed'
        else state='error'
      }
    }catch{state='error'}finally{busy=false}
    emit('gp-offer-result',state)
  }
  win.addEventListener('message',event=>{
    if (!opener || event.source!==opener || event.origin!==offerOrigin) return
    const m=event.data
    if (!m || m.id!==id) return
    if (m.type==='gp-offer-check') void check()
    else if (m.type==='gp-offer-submit') void submit(m.note)
  })
  void check()
}
if(typeof window!=='undefined') startBridge(window,document,window.fetch.bind(window))
