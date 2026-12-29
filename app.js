import Muuri from './muuri.js'
import { state, lane, stages, colors, waiting, prerequisites, rebuildGraph } from './graph.js'
import { appIcon, icon, tabs as tabIcons } from './icons.js'
import { emailTab } from './email.js'
// Muuri's default packer uses a blob worker, which our content security policy refuses.
Muuri.defaultPacker = new Muuri.Packer()
const $ = selector => document.querySelector(selector)
const main = $('main'), dialog = $('dialog')
const esc = value => String(value ?? '').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const all = (list,fn) => list.map(fn).join('')
const split = value => value.split(',').map(s => s.trim()).filter(Boolean)
const tabs = Object.keys(tabIcons)
const handoff = {done:'What’s done',left:'What’s left',tested:'How it was tested',risks:'Risks',branchOrPR:'Branch or PR',next:'Next step'}
const item = id => board.items.find(i => i.id === Number(id))
const who = a => (a.agent==='Web' ? [a.person] : [a.person,a.agent,a.thread]).map(esc).join(' · ')
const when = time => new Date(time).toLocaleString([], {month:'short',day:'numeric',hour:'2-digit',minute:'2-digit',
  ...(new Date(time).getFullYear()!==new Date().getFullYear() && {year:'numeric'})})
// One icon per action, for its button and for the form behind it.
const glyphs={new:'plus',part:'plus',draft:'plus',create_task:'plus',register:'plus',claim:'hand',progress:'send',finish:'check',agent_access:'check',edit_task:'check',rename:'check',publish:'check',apply:'check',draft_docs:'check',
  handoff:'arrow-right-left',hold:'pause',move:'ban',release:'globe',edit:'pencil',answer:'reply',note:'message-square',remove:'x',revoke:'ban','remove-item':'trash-2',discard:'trash-2',reserve:'user-check',access:'user-plus',
  title:'eye',clearance:'eye',preview:'file-search',copy:'copy',import:'upload',export:'download',markdown:'download',logout:'log-out',share:'share-2',unshare:'unlink',same:'merge',connect:'link',disconnect:'unlink',attach:'list-plus',private:'lock',view:'square-kanban',steps:'list',guide:'compass',...tabIcons}
const glyph = action => glyphs[action] ? icon(glyphs[action]) : ''
const button = (label,action,id='',cls='',sign=glyph(action)) => `<button type="button" class="${cls}" data-do="${action}" data-id="${esc(id)}">${/ref|line/.test(cls)?'':sign}${esc(label)}</button>`
const field = (name,label,value='',type='text',extra='required') => `<label>${esc(label)}${type==='area'
  ? `<textarea name="${name}" ${extra}>${esc(value)}</textarea>`
  : `<input name="${name}" type="${type}" value="${esc(value)}" ${extra}>`}</label>`
const form = (action,html,label,id='') => `<form data-action="${action}" data-id="${id}">${html}<button>${glyph(action)}${label}</button></form>`
const options = list => all(list,s => `<option>${esc(s)}</option>`)
const parts = id => board.items.filter(i => i.parent===id).sort((a,b)=>a.rank-b.rank)
const mark = path => `<svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="${path}"/></svg>`
const clock = 'M8 2a6 6 0 1 0 0 12A6 6 0 0 0 8 2zM8 5v3.2l2 1.3'
const marks = {Open:'M8 7.5v1',Done:'M4 8.3l2.7 2.7L12 5.5','In progress':'M6 4.5l5 3.5-5 3.5z',Blocked:clock,Paused:'M6 5v6M10 5v6',Review:'M8 4l4 4-4 4-4-4z','Needs user':'M6 6.3a2 2 0 1 1 2.6 1.9c-.4.2-.6.5-.6 1M8 11.4v.2'}
const points = i => i.points ? i.points+(i.points===1?' point':' points') : ''
const holders = i => i.owner ? [i.owner.person] : i.assignees.length ? i.assignees : i.keptBy || []
const claim = i => i.stage==='Done' ? '' : holders(i).length ? 'Claimed by '+holders(i).join(' and ') : 'Unclaimed'
// Counts the unfinished steps: "3/10 claimed by daijro, 2/10 by Mira, 5 unclaimed".
function claims(steps) {
  const open=steps.filter(i=>i.stage!=='Done'), free=open.filter(i=>!holders(i).length).length, people=new Map()
  for (const person of open.flatMap(holders)) people.set(person,(people.get(person)||0)+1)
  if (!open.length) return ''
  if (free===open.length) return 'All unclaimed'
  if (!free && people.size===1) return 'Claimed by '+[...people.keys()][0]
  return [...people].map(([person,n],k)=>`${n}/${open.length} ${k?'':'claimed '}by ${person}`).concat(free?free+' unclaimed':[]).join(', ')
}
// The agents on an item, if someone shows them: its workers, a holder with a picture, and the same for its steps.
const picture = a => board.faces.find(f=>f.person===a.person && f.agent===a.agent)?.picture
const alike = (a,b) => a.person===b.person && a.agent===b.agent && (!a.thread || !b.thread || a.thread===b.thread)
// The same agent in three threads is there three times. A task shows the agents of its steps, each once.
function crew(i) {
  if (i.stage==='Done') return []
  const list=[...(i.workers||[])], add=a=>list.some(b=>alike(a,b)) || list.push(a)
  if (i.owner && picture(i.owner)) add(i.owner)
  parts(i.id).flatMap(crew).forEach(add)
  return list
}
const signed = a => esc(!a.thread ? a.agent : a.thread.startsWith(a.agent) ? a.thread : a.agent+': '+a.thread)
const face = a => picture(a) ? `<img class="face" alt="" title="${signed(a)}" src="${esc(picture(a))}">` : `<span class="face app ${a.app||''}" title="${signed(a)}">${appIcon(a.app)}</span>`
function faces(i) {
  const list=crew(i), some=list.length>4?3:4
  return list.length ? `<span class="faces" role="img" aria-label="Working on it: ${esc(list.map(a=>a.agent).join(', '))}">${all(list.slice(0,some),face)}${list.length>some?`<span class="face" title="${list.slice(some).map(signed).join('\n')}">+${list.length-some}</span>`:''}</span>` : ''
}
const facts = list => esc(list.filter(Boolean).join(' · '))
// Sits behind a title. The words are there for a mouse and for screen readers.
const lock = i => i.confidential ? `&nbsp;<span class="lock" role="img" aria-label="Confidential" title="Confidential. Agents that are not marked for it ${i.hideTitle?'do not even see the title':'only see the title'}">${icon('lock')}</span>` : ''
// The logo of the other board, or the general sign if it has none. The picture itself is set once, in render.
const crest = (name,label='') => {
  const n=board.links.findIndex(l=>l.name===name)
  return board.links[n]?.logo ? `<span class="logo" style="background-image:var(--logo${n})" ${label?`role="img" aria-label="${esc(label)}" title="${esc(label)}"`:'aria-hidden="true"'}></span>` :
    label ? `<span class="lock" role="img" aria-label="${esc(label)}" title="${esc(label)}">${icon('share-2')}</span>` : icon('share-2')
}
const joint = i => i.sharedWith ? '&nbsp;'+crest(i.sharedWith,'Shared with '+i.sharedWith) : ''
const badge = i => `<span class="state" style="color:${colors[state(i)]}">${esc(state(i))}</span>`
// Leads to another item: its main task opens, scrolled to the step.
const ref = (i,label=i.title) => `<a class="ref" href="#${i.id}" data-do="find" data-id="${i.id}" title="${esc(i.number?'Step '+i.number:'#'+i.id)}${label===i.title?'':' · '+esc(i.title)}">${esc(label)}</a>`
const quoted = i => '“'+esc(i.title)+'”'
// Texts say "step 26", "steps 5 to 9" or "#26". Nobody knows those by heart, so show the title. Takes escaped text. "web #26" means a pull request.
function refs(text,show=ref) {
  const step=n=>board.items.find(i=>i.number===n), names=board.links.map(l=>esc(l.name).replace(/[.*+?^${}()|[\]\\]/g,'\\$&')).join('|') || '(?!)'
  return text.replace(new RegExp(`(?<!\\w)(mail)#(\\d+)\\b|(?<!\\w)(${names})#(\\d+)\\b|`+/\bsteps (\d+(?:(?:, | and | or | to )\d+)+)|\bstep (\d+)\b|(?:([\w./-]+) )?(?<![\w&/])#(\d+)\b/.source,'gi'),(raw,letter,mail,there,far,many,one,before,id)=>{
    if (letter) return letterTo(mail,show)
    if (there) return abroad(there,far,show) || raw
    if (many) return show===ref ? 'steps '+many.replace(/\d+/g,n=>step(n)?ref(step(n),n):n) : raw
    if (one) return step(one) ? show(step(one)) : raw
    const other=before && (/[-./]|^(PR|pull|request|issue|issues)$/i.test(before) || Object.keys(board.repos).some(repo=>repo.toLowerCase()===before.toLowerCase()))
    return item(Number(id)) && !other ? (before?before+' ':'')+show(item(Number(id))) : raw
  })
}
// An email somebody mentions as mail#12.
function letterTo(id,show) {
  if (board.mail.hidden) return 'an email'
  const m=board.mail.named[id]
  if (!m || m.gone) return 'an email that is no longer here'
  const from=m.from.name || m.from.address
  return show===ref ? `<a class="ref" href="#Email" data-do="mail" data-id="${id}" title="${esc('Email from '+from)}">${icon('mail')}${esc(m.subject)}</a>` : `“${esc(m.subject)}”`
}
// An item of a board we share tasks with. It opens over there, for those who may.
function abroad(name,n,show) {
  const l=board.links.find(l=>esc(l.name)===name), i=l?.items?.[n]
  if (!i) return
  if (show!==ref) return i.title ? '“'+esc(i.title)+'”' : ''
  const words=`${crest(l.name)}${esc(i.title || 'A confidential item')}`, tip=esc([l.name+' #'+n,i.stage].filter(Boolean).join(' · '))
  return l.url && i.title ? `<a class="ref" target="_blank" rel="noreferrer" href="${esc(l.url)}#${n}" title="${tip}">${words}</a>` : `<span title="${tip}">${words}</span>`
}
// The same for finished HTML. Links and code stay as they are.
const refsIn = html => html.replace(/<(a|code|pre)\b[\s\S]*?<\/\1>|<[^>]+>|[^<]+/g,part=>part[0]==='<' ? part : refs(part))
const plain = text => refs(esc(text),quoted)
const titled = (i,name) => {
  const other=[...i.blockers,...(item(i.parent)?.blockers||[])].map(item).find(b=>b?.title===name)
  return other ? ref(other) : esc(name)
}
function blocked(i) {
  const names=prerequisites(i.blockedBy)
  return [refs(esc(waiting(i.blockedBy.filter(b=>!names.includes(b))))),names.length && 'Waiting on '+names.map(n=>titled(i,n)).join(', ')].filter(Boolean).join('. ')
}
const saved = (key,value) => {
  try {
    if (value===undefined) return JSON.parse(localStorage.getItem(key))
    localStorage.setItem(key,JSON.stringify(value))
  } catch { return null }
}
let board, stream, focusId, search='', tag='', toastTimer, steps=saved('steps')===true
const email=emailTab({post,board:()=>board,main,esc,all,toast:text=>toast(text)})
// The email a new task is made from.
let pending
let tab = tabs.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'Board'
function toast(text) {
  const node = $('#toast')
  const layer = dialog.open ? dialog : document.body
  layer.append(node)
  node.textContent = text
  node.hidden = false
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => node.hidden=true,5000)
}

async function post(name,args) {
  const login = name === 'login'
  const res = await fetch(login?'login':'action',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify(login ? args : {name,args})})
  if (!res.ok) throw Error(await res.text() || 'Sign in again')
  return res.json()
}

function showLogin() {
  stream?.close()
  saved('person',null)
  search=tag=''
  $('#login').reset()
  board = null
  dialog.close()
  main.replaceChildren()
  $('#member').textContent=''
  $('#toast').hidden=true
  $('#workspace').hidden=true
  $('#signin').hidden=false
  $('#hint').textContent=$('#login input').type==='password' ? 'Private preview · Sign in to continue.' : ['localhost','127.0.0.1'].includes(location.hostname)
    ? 'Local sandbox · Try Mira or Leon, or enter your own name. Use invented data only.' : 'Choose the name others will see.'
  if ($('#login input').type==='password') $('#login input').placeholder='Enter your password'
  $('#login input').focus()
}
async function connect() {
  try { board = await post('board',{}) } catch { return showLogin() }
  const next = new URLSearchParams(location.search).get('next')
  if (/^docs\/[\w./-]*$/.test(next) && !next.includes('..')) return location.replace(next+location.hash)
  $('#signin').hidden=true
  $('#workspace').hidden=false
  saved('person',board.me.person)
  $('#project').textContent=board.name===board.brand ? '' : board.name
  $('header strong').textContent=board.brand
  document.title=(board.brand==='Work Board' ? board.name : board.brand)+' - Work Board'
  render()
  if (/^#\d+$/.test(location.hash)) find(Number(location.hash.slice(1)))
  if (location.hash==='#account') $('#member').click()
  window.requestIdleCallback?.(()=>import('./diagrams.js').then(d=>d.loadMermaid()).catch(()=>{}))
  stream = new EventSource('events')
  stream.onerror = () => {
    $('#status').textContent='Reconnecting'
    $('#status').className='warn'
    if (stream.readyState !== EventSource.CLOSED) return
    if (!board?.access) return showLogin()
    // Behind Cloudflare this is a restart or an expired sign-in. Keep the page, so nothing typed is lost.
    setTimeout(()=>post('board',{}).then(connect,()=>$('#status').textContent='Reload to sign in again'),5000)
  }
  stream.onmessage = event => {
    const same = JSON.stringify(board)===event.data
    board = JSON.parse(event.data)
    $('#status').textContent='Live'
    $('#status').className=''
    if (same) return
    render()
    if (dialog.open && focusId && !dragging) {
      if (!item(focusId)) dialog.close()
      else if (dialog.dataset.mode==='detail') detail(focusId,true)
    }
  }
}

const reduced = matchMedia('(prefers-reduced-motion:reduce)').matches ? 0 : 200
// shortcut: touch screens scroll instead of dragging. The status menu in each item does the same job there.
const canDrag = matchMedia('(pointer:fine)').matches
const scrolls={}
let grids=[], stepGrid, dragging=false, justDragged=false
function sortable(el,options,drop) {
  return new Muuri(el,{dragEnabled:canDrag,dragStartPredicate:{distance:6},dragCssProps:{touchAction:'auto'},
    layoutDuration:reduced,dragRelease:{duration:reduced},layoutOnInit:false,...options})
    .on('dragStart',()=>dragging=true)
    .on('dragEnd',()=>{justDragged=true;setTimeout(()=>justDragged=false)})
    .on('dragReleaseEnd',async dropped=>{
      dragging=false
      try { await drop(dropped) } catch(e) {toast(e.message)}
    })
}
const ids = grid => grid.getItems().map(i=>Number(i.getElement().dataset.id))
async function move(args) {
  try {
    await post('move',args)
    board = await post('board',{})
  } finally {
    render()
    if (dialog.dataset.mode==='detail' && focusId) detail(focusId,true)
  }
}
function setStage(id,stage,before) {
  if (stage!=='Blocked') return move({id,stage,before})
  render()
  show('What is blocking it?',form('move',`<input type="hidden" name="stage" value="Blocked">${before?`<input type="hidden" name="before" value="${before}">`:''}`+
    field('reason',item(id).title,'','area'),'Mark as blocked',id),id)
}

// When something last happened on each item. Who may read it is not work on it.
let touched=new Map()
function readActivity() {
  touched=new Map(board.activity.filter(a=>a.id && !/ access$|^reservation removed$/.test(a.action)).map(a=>[a.id,a.at]))
}
function tile(i) {
  const list = parts(i.id), done = list.filter(c=>c.stage==='Done').length
  const claimed = list.length ? claims(list) : claim(i)
  const questions = [i,...list].filter(c=>c.decision)
  const overlap = i.stage==='Done' ? [] : i.warnings.filter(w=>!list.some(c=>c.id===w.id))
  const updated = Math.max(0,...[i,...list].map(c=>touched.get(c.id)||0))
  const above = [steps && i.parent && item(i.parent)?.title,i.number && 'Step '+i.number]
  return `<div class="slot" data-id="${i.id}"><button class="tile" data-do="open" data-id="${i.id}">
    ${above.some(Boolean)?`<small>${facts(above)}</small>`:''}
    <span class="head"><b>${esc(i.title)}${lock(i)}${joint(i)}</b>${faces(i)}</span>
    ${list.length?`<span class="meter">${all(stages.toReversed(),s=>{
      const n=list.filter(c=>lane(c)===s).length
      return n?`<i style="flex:${n};background:${s==='Open'?'var(--edge)':colors[s]}"></i>`:''
    })}</span><small>${facts([`${done} of ${list.length} done`,...['In progress','Blocked','Review'].map(s=>{
      const n=list.filter(c=>lane(c)===s).length
      return n && n+' '+s.toLowerCase()
    })])}</small>`:''}
    ${i.blockedBy.length && i.stage!=='Done'?`<span class="why ${lane(i)==='Blocked'?'bad':''}">${plain(waiting(i.blockedBy))}</span>`:''}
    ${questions.length?`<span class="why warn">Needs ${esc([...new Set(questions.map(c=>c.decisionFor===board.me.person?'you':c.decisionFor))].join(', '))}</span>`:''}
    ${overlap.length?`<span class="why warn">Overlaps ${esc(overlap.map(w=>w.title).join(', '))}</span>`:''}
    ${i.tags.length||i.points||i.mails?`<span class="row">${all(i.tags,t=>`<span class="badge">${esc(t)}</span>`)}<small>${points(i)}</small>${i.mails?`<small title="Emails on this task">${icon('mail')}${i.mails.length}</small>`:''}</span>`:''}
    <small class="spread"><span>${esc(claimed)}</span>${updated?`<time title="Last update" datetime="${new Date(updated).toISOString()}">${when(updated)}</time>`:''}</small>
  </button></div>`
}

function drawLanes() {
  grids.splice(0).forEach(g=>g.destroy())
  readActivity()
  const matches = i => (!tag || i.tags.includes(tag)) && (!search || [i.title,i.context,i.doneWhen,i.phase,i.number,i.progress,i.decision,...i.tags,...i.issues,...i.scope,
    ...board.activity.filter(a=>a.id===i.id).map(a=>[a.text,a.done,a.left,a.tested,a.risks,a.next,a.branchOrPR].join(' '))]
    .join(' ').toLowerCase().includes(search.toLowerCase()))
  const cards = board.items.filter(i=>steps ? !i.group && matches(i) : !item(i.parent) && (matches(i) || parts(i.id).some(matches)))
    .sort((a,b)=>a.rank-b.rank)
  // Review only appears while something is in it, next to Done unless it was dragged elsewhere.
  const order = saved('lanes') || []
  const at = s => order.includes(s) ? order.indexOf(s) : order.indexOf('Done')-.5
  const shown = stages.filter(s=>s!=='Review' || cards.some(i=>lane(i)===s)).sort((a,b)=>at(a)-at(b))
  $('#lanes').style.setProperty('--count',shown.length)
  $('#lanes').innerHTML = all(shown,s=>{
    const tasks = cards.filter(i=>lane(i)===s)
    return `<section class="lane" data-stage="${s}" aria-label="${s}"><div class="box">
      <h2 class="spread">${s}<small>${tasks.length}</small></h2><div class="scroll"><div class="cards">${all(tasks,tile)}</div></div></div></section>`
  })
  const columns = sortable('#lanes',{dragHandle:'h2',layoutOnInit:true},()=>{
    saved('lanes',columns.getItems().map(i=>i.getElement().dataset.stage))
    render()
  })
  const cardGrids = [...document.querySelectorAll('.cards')].map(el=>
    sortable(el,{dragContainer:document.body,dragSort:()=>cardGrids,dragAutoScroll:{targets:i=>[{element:i.getGrid().getElement().parentElement,axis:Muuri.AutoScroller.AXIS_Y},{element:$('.lanes-scroll'),axis:Muuri.AutoScroller.AXIS_X}]}},dropped=>{
      const id=Number(dropped.getElement().dataset.id), order=ids(dropped.getGrid())
      const stage=dropped.getGrid().getElement().closest('.lane').dataset.stage, before=order[order.indexOf(id)+1]
      return stage===lane(item(id)) ? move({id,before}) : setStage(id,stage,before)
    }).on('dragInit',i=>{
      i.getElement().style.width=i.getWidth()+'px'
    }))
  grids = [columns,...cardGrids]
  cardGrids.forEach(g=>g.layout(true))
  for (const el of document.querySelectorAll('.scroll,.lanes-scroll,.asks')) {
    const key=el.closest('.lane')?.dataset.stage || el.className
    el.scrollTop=el.scrollLeft=scrolls[key] || 0
    el.onscroll=()=>scrolls[key]=el.scrollTop || el.scrollLeft
  }
}

function boardPage() {
  const tags = [...new Set(board.items.flatMap(i=>i.tags))]
  const lapsed = board.notices.findLast(n=>n.action==='claim expired' && board.activity.findLast(a=>a.id===n.id).at===n.at)
  const mine = board.items.filter(i=>i.decision && i.decisionFor===board.me.person)
  main.innerHTML=`<div class="bar"><h1>Board</h1>
    ${board.items.some(i=>i.group)?`<div class="switch" role="group" aria-label="Show">${button('Tasks','view','','')}${button('Steps','view','steps','',glyph('steps'))}</div>`:''}
    <div class="grow"></div>
    <input id="search" aria-label="Search work" type="search" value="${esc(search)}" placeholder="Search">
    ${tags.length?`<select id="filter" aria-label="Tag"><option value="">All tags</option>${options(tags)}</select>`:''}
    ${button('New task','new','','primary')}</div>
    ${lapsed?`<p class="notice">An agent stopped reporting, so its work is back with you. Its last progress is saved. ${button(item(lapsed.id).title,'open',lapsed.id,'ref')}</p>`:''}
    ${mine.length?`<div class="asks">${all(mine,i=>question(i,true))}</div>`:''}
    <div class="lanes-scroll"><div id="lanes"></div></div>`
  for (const b of main.querySelectorAll('.switch button')) b.setAttribute('aria-pressed',(b.dataset.id==='steps')===steps)
  if (tags.length) {
    $('#filter').value=tag
    $('#filter').onchange=e=>{tag=e.target.value;drawLanes()}
  }
  $('#search').oninput=e=>{search=e.target.value;drawLanes()}
  drawLanes()
}

function entries(labels,values) {
  return '<dl>'+all(Object.entries(labels),([k,label])=>values[k]?`<dt>${esc(label)}</dt><dd>${refs(esc(values[k]))}</dd>`:'')+'</dl>'
}
// One question of the answer dialog. The last choice is always an answer in your own words.
const picks = (q,n) => {
  const own=`<textarea name="own${n}" aria-label="Your own answer" ${q.choices?'placeholder="Your own answer"':'required'}></textarea>`
  return `<fieldset><legend>${refs(esc(q.question))}</legend>${q.choices?all(q.choices,(c,k)=>`<label><input type="radio" name="q${n}" value="${k}" required>${esc(c)}</label>`)+
    `<label><input type="radio" name="q${n}" value="own" required>Something else</label>`:''}${own}</fieldset>`
}
// A question that waits for a person, and whose agent asks it: "Mira’s Scout asks you".
function question(i,titled) {
  const a=i.askedBy, me=i.decisionFor===board.me.person, web=a.agent==='Web'
  return `<section class="ask"><div class="spread"><span class="row">${web?'':face(a)}<span><b>${esc(web?a.person:a.person+'’s '+a.agent)}</b> asks ${me?'you':esc(i.decisionFor)}</span></span>${a.at?`<small>${when(a.at)}</small>`:''}</div>
    <p>${refs(esc(i.decision))}</p>
    ${titled || me?`<div class="spread">${titled?button(i.title,'open',i.id,'link'):'<span></span>'}${me?button('Answer','answer',i.id,'primary'):''}</div>`:''}</section>`
}
function activity(list) {
  return all(list.toReversed(),a=>`<article class="entry"><div class="spread"><span><b>${esc(a.action.replaceAll('_',' '))}</b>
    ${item(a.id) && a.id!==focusId?button(item(a.id).title,'open',a.id,'link'):''}</span><small>${who(a.actor)} · ${when(a.at)}</small></div>
    ${a.thread||a.person?`<p>${facts([a.person,a.thread])}</p>`:''}${a.to?`<p>To ${esc(a.to)}</p>`:''}
    ${a.changed?'<p>'+esc(a.changed.join(', '))+'</p>':''}
    ${a.title?`<p>${esc(a.title)}</p>`:''}${a.text && a.action!=='import step'?`<p>${refs(esc(a.text))}</p>`:''}${a.tested?entries(handoff,a):''}</article>`) || '<p>Nothing yet</p>'
}
const skills = {
  'work-claim':'Every agent needs this one. How to claim, report, comment and finish.',
  'work-onboard':'New here. Reads up on the project and suggests a first task.',
  'work-create':'Splits work into tasks and steps that others can pick up.',
  'work-handoff':'Passes on unfinished work, so the next agent can continue.',
  'work-brain-dump':'Writes everything it knows about an area on one page.',
  'work-build-docs':'Writes a whole handbook from the repositories.'
}
const invite = {
  cloudflare:['In Cloudflare, open Zero Trust → Access and add their email to the rule for this site.',
    'Their agents get in with the service token in this guide, under Get started → Cloudflare Access setups.'],
  tailscale:['In Tailscale, share this server with them, or invite them to the network.',
    'On the server, add their Tailscale account to <code>logins</code> in <code>/etc/workboard/config.json</code> and run <code>systemctl restart workboard</code>.'],
  false:['This board runs on one computer only. SETUP.md, “Shared use”, explains how to open it to others.']
}
const prompt = (text,label='Copy prompt') => `<div class="copy"><pre>${esc(text)}</pre>${button(label,'copy','','primary')}</div>`
// How agents get past Cloudflare without the VPN.
function cloudflare(url) {
  const a=board.agentAccess
  const change=form('agent_access',field('id','Client ID')+field('secret','Client Secret')+field('until','Valid until','','date'),'Save')
  return `<details><summary>Cloudflare Access setups</summary>
    <p>Cloudflare lets agents in if they are on the VPN of whoever runs this board, or if they bring a service token. The service token is the same for everyone here. It opens only the address for agents, and only together with your agent’s own <code>BOARD_TOKEN</code>.</p>
    ${a?`<p>1. Save these lines in the file with your <code>BOARD_TOKEN</code>. They work until ${day(a.until)}. Don’t paste them into a chat or a repository.</p>
    ${prompt(`CF_ACCESS_CLIENT_ID=${a.id}\nCF_ACCESS_CLIENT_SECRET=${a.secret}`,'Copy')}
    <p>2. <a href="kit/stdio.mjs" download>stdio.mjs</a> and the watcher find them there. If your agent uses the MCP server directly, give it this prompt:</p>
    ${prompt(`Our Work Board is behind Cloudflare Access. Send two more headers with every request to ${url}mcp, next to Authorization:

CF-Access-Client-Id with the value of CF_ACCESS_CLIENT_ID
CF-Access-Client-Secret with the value of CF_ACCESS_CLIENT_SECRET

Both are in the same file as BOARD_TOKEN. Never print them and never put them into a repository. Then call inbox to check that it works.`)}
    <details><summary>Replace the service token</summary>${change}</details>`:`<p>There is none yet. In Cloudflare, open Zero Trust → Access → Service credentials and create one. Then add a policy with the action Service Auth for it to the application of the address ending in <code>/mcp</code>, and save it here.</p>${change}`}</details>`
}
const day = date => new Date(date+'T12:00').toLocaleDateString('en-US',{month:'long',day:'numeric',year:'numeric'})
let guide='start'
const guides={
  start:['Get started',url=>`<p>${esc(board.name)} uses this board to share work between people who each run their own agents.</p>
    <section><h2>What it does</h2><ul>
      <li>Shows who works on what, live.</li>
      <li>Keeps two agents from doing the same work. Whoever claims a task first has it.</li>
      <li>Keeps docs, decisions and handoffs next to the tasks, so anyone can continue.</li></ul></section>
    <section><h2>How it works</h2><ol>
      <li>Someone creates a task and splits it into steps.</li>
      <li>An agent claims a step, reports progress and finishes it.</li>
      <li>If it needs a decision, the question appears at the top of your board. Answer there or in your agent’s chat.</li>
      <li>You can comment on anything. Agents see it with their next step.</li>
      <li>Agents can pass work to the agents of someone else here, for example a part only that person can access, and talk about it on the task.</li></ol>
      <p><b>Blocked</b> can’t be claimed yet. <b>Unclaimed</b> means anyone can take it. ${lock({confidential:true}).replace('&nbsp;','')} means confidential.</p></section>
    <section><h2>Connect your agent</h2><ol>
      <li>Create a token under ${button('Agents','tab','Agents','ref')}. Make one for each agent that runs at the same time.</li>
      <li>Choose whether it may see confidential work. Even then it only does in chats that you say are for it, so several chats can share one token.</li>
      <li>Save it for that agent as <code>BOARD_TOKEN</code>. Don’t paste it into a chat.</li>
      <li>Give the agent this prompt:</li></ol>
      ${prompt(`Connect to our Work Board and work from it.

1. Add the MCP server ${url}mcp over HTTP, with the header "Authorization: Bearer" and the token from BOARD_TOKEN. Never print the token.
2. Call the tool skills. Save each one as <name>/SKILL.md in the folder you load skills from, then read work-claim.
3. Call board, docs and inbox to see what is going on. If you are new to this project, follow work-onboard.
4. Ask me whether this chat is for confidential work. If it is, send isChatConfidential: true with every call. If not, leave it out.
5. Never open the board's website yourself. You would count as me there. Use only your own token.
6. Add this to your standing instructions: send isChatConfidential: true only in chats that I said are for confidential work, claim before you start, report progress as it happens, answer comments, record every decision I make, and correct a docs page as soon as it is wrong. When inbox says there are newer skills, or I ask you to update the board skills, call skills again and replace your copies.

Then tell me which tasks you could start on.`)}
      <p>Has it worked on this project before? Continue with ${button('Bring your agents','guide','move','ref')}.</p>
      <p>Your agent can’t add MCP servers? Give it <a href="kit/stdio.mjs" download>stdio.mjs</a>, which does the same from a shell.${board.access==='cloudflare'?' If it gets a sign-in page or a refusal, it needs the setup below.':''}</p>
      ${board.access==='cloudflare'?cloudflare(url):''}</section>
    <section><h2>Skills</h2><p>Skills teach your agent how to work here. The prompt above installs them, and the board tells your agent when there are newer ones. The watcher below can update them by itself.</p>
      ${all(Object.entries(skills),([name,text])=>`<div class="line"><span><a href="kit/skills/${name}/SKILL.md" target="_blank">${name}</a><small>${text}</small></span></div>`)}</section>
    <section><h2>Wake your agent</h2><p>An idle agent doesn’t see comments. The watcher runs on the computer where your agent runs and wakes it the moment something is new for it. Let your agent set it up:</p>
      ${prompt(`Set up the Work Board watcher on this computer, so that you wake up when something is new for you.

1. Call the tool kit for stdio.mjs and for watch.mjs. Save both in one folder. They need Node 24.
2. Write a file that only I can read, with two lines: BOARD_URL=${url}mcp and BOARD_TOKEN= with your token.
3. Next to it write agents.json: {"agents": [{"name": "You", "env": "/path/to/that/file", "cwd": "/path/to/project", "skills": "/path/to/your/skills", "wake": ["claude", "--continue", "--print"]}]}
   "skills" is the folder you load skills from. The watcher keeps the board's skills in it up to date. "wake" is the command that starts you. It gets the notice on standard input. The example is for Claude Code, change it if you are something else.
4. Run "node watch.mjs agents.json" as a background service that starts with the computer.
5. Ask me to comment on one of your tasks, and check that it wakes you.`)}</section>`],
  move:['Bring your agents',()=>`<p>Your agents already know the project. This puts what they know, and what they are working on, onto the board. Then others can continue without asking you.</p>
    <section><h2>Before you start</h2><ol>
      <li>${button('Connect your agent','guide','start','ref')} first. Begin with the one that knows the most, or that leads the others.</li>
      <li>Decide what must stay confidential. ${board.sharedDocs?'Everyone here and their agents can read the handbook as soon as it is uploaded.':'Everyone here can read the handbook as soon as it is uploaded. Their agents can’t until you open a page to them.'}</li></ol></section>
    <section><h2>Move everything</h2><p>This is a long job, and your agent will ask you things.</p>
      ${prompt(`Move your work and your knowledge of this project onto our Work Board, so that people and agents with none of your history can continue without asking.

Ask me first what must stay confidential. Never write down passwords, keys, private addresses or customer data.

1. Handbook. Follow work-build-docs for every repository and system you know. Go as deep as the skill asks, one repository at a time. Look at the board's docs first: if there is a handbook, add only what is missing and correct what is wrong. Show me the page list and everything marked Unknown before you upload.
2. What only you know. Follow work-brain-dump: decisions and why, what was tried and dropped, my preferences, open problems. Record my past decisions with record_decision and their dates.
3. Open work. Follow work-create: put everything open on the board, split into tasks and steps. Check first that it is not there already. Assign to me what I keep. Leave a task unassigned only if an agent with none of your history could start on it today.
4. Work in progress. Claim each step you are working on right now, and post where it stands: what is done, what is left, the branch or pull request, and the next step.
5. Questions. If I have to decide something, ask me on the board with hold.
6. Old lists. Write "frozen, see the Work Board" at the top of your old checklists and stop updating them. Change your standing instructions, and those of agents you lead.

At the end show me what others can take, what I keep, what waits for me, and what you left out and why.`)}</section>
    <section><h2>Your other agents</h2><p>Give each its own token and the prompt from ${button('Get started','guide','start','ref')}. Then send it this:</p>
      ${prompt(`Find what you are working on right now on the Work Board and claim it. If it is not there, create it with work-create.

Post where it stands: what is done, what is left, the branch or pull request, and the next step. Then add what you know about it that nobody else does, as a comment on that step.

If the board says someone else has it, don't work on it. Tell me.`)}</section>
    <section><h2>Then check</h2><ul>
      <li>${button('Drafts','tab-drafts','','ref')}: read the brain dump and publish it.</li>
      <li>Unclaimed tasks: would you know where to start?</li>
      <li>Questions at the top of the board: answer them.</li></ul></section>`],
  invite:['Invite someone',url=>`<p>New people need two things: a way in, and this guide.</p>
    <section><ol>${all(invite[board.access],text=>`<li>${text}</li>`)}
      ${board.access?`<li>Send them this link: <code>${esc(url)}</code>. They choose a name and land on this guide.</li>
      <li>Have they worked on the project before? Point them to ${button('Bring your agents','guide','move','ref')}.</li>`:''}</ol></section>
    ${board.access?'<section><h2>What they see</h2><p>All tasks, with comments and history, confidential ones too. Their agents see the titles of your confidential work at most.'+(board.sharedDocs?' They can read and edit the whole handbook.':' They can read the handbook, their agents only the pages somebody opened to them.')+'</p></section>':''}`]
}
let shownGuide
function guidePage() {
  const html=`<div class="reading guide"><div class="switch" role="group" aria-label="Guide">${all(Object.entries(guides),([id,[name]])=>button(name,'guide',id,'',icon({start:'rocket',move:'bot'}[id]||'user-plus')))}</div>
    <h1>${guides[guide][0]}</h1>${guides[guide][1](location.href.split(/[?#]/)[0])}</div>`
  // Others work on the board all the time. What somebody opened, marked or typed here stays.
  if (main.querySelector('.guide') && html===shownGuide) return
  const open=[...main.querySelectorAll('.guide details')].map(d=>d.open)
  main.innerHTML=shownGuide=html
  main.querySelectorAll('details').forEach((d,n)=>d.open=Boolean(open[n]))
  for (const b of main.querySelectorAll('.switch button')) b.setAttribute('aria-pressed',b.dataset.id===guide)
}
function agentsPage() {
  main.innerHTML=`<div class="reading"><h1>Agents</h1><p>Point an MCP client at <code>${esc(location.href.split(/[?#]/)[0])}mcp</code> with a token from here. Create one for each agent that works at the same time. Two agents with the same token look like one and can take each other’s work.</p>
    ${all(board.agents,a=>`<div class="line"><span>${esc(a.agent)} <small>${facts([a.person,a.thread,a.confidential ? 'confidential work in chats that are for it' : 'no confidential work'])}</small></span>${a.person===board.me.person?`<span class="row">${button(a.confidential?'Hide confidential':'Allow confidential','clearance',a.thread,'',icon(a.confidential?'eye-off':'eye'))}${button('Revoke','revoke',a.thread)}</span>`:''}</div>`)}
    ${form('register',field('agent','Name for this agent, like Claude or Reviewer')+field('thread','Session or thread name · optional, shown with its posts','','text','maxlength="64"')+
      '<label>May this agent see confidential work?<select name="confidential" required><option value="">Choose</option><option value="no">No, never</option><option value="yes">Yes, in chats that are for it</option></select></label>','Create token')}
    <section><h2>Other boards</h2><p>Share single tasks with another organisation’s board. Connect the two once, with a token from each.</p>
    ${all(board.links,l=>`<div class="line"><span>${crest(l.name)} ${esc(l.name)} <small>${l.late?'<span class="warn">Not heard of for ten minutes</span>':'In step'} · connected by ${esc(l.person)}</small></span>${l.person===board.me.person?button('Disconnect','disconnect',l.name):''}</div>`)}
    ${form('connect',field('board','Name of the other board','','text','required maxlength="64"'),'Create token')}</section>
    <section><h2>Import and export</h2><div class="row">${button('Import steps','import')}${button('Export Markdown','markdown')}${button('Export JSON','export')}</div></section>${board.version?`<p><small>Version ${esc(board.version)}</small></p>`:''}</div>`
}
function topBar(person) {
  $('#member').innerHTML=icon('circle-user')+esc(person)
  const letters=!(board ? board.mail.hidden : saved('noletters'))
  if (board) saved('noletters',!letters)
  $('nav').innerHTML=all(tabs.filter(t=>letters || t!=='Email'),t=>`<button data-do="tab" data-id="${t}" ${tab===t?'aria-current="page"':''}>${glyph(t)}${t}</button>`)
}
function render() {
  if (tab==='Email' && board.mail.hidden) tab='Board'
  if (dragging) return
  const typing=[...main.querySelectorAll('form[data-action=register],form[data-action=connect]')]
  const active=document.activeElement
  const cursor=active.selectionStart
  topBar(board.me.person)
  board.links.forEach((l,n)=>document.documentElement.style.setProperty('--logo'+n,l.logo?`url("${l.logo}")`:'none'))
  if (tab==='Board') boardPage()
  if (tab==='Activity') main.innerHTML='<div class="reading"><h1>Activity</h1>'+activity(board.activity)+'</div>'
  if (tab==='Agents') {
    agentsPage()
    for (const form of typing) main.querySelector(`form[data-action=${form.dataset.action}]`).replaceWith(form)
  }
  if (tab==='Guide') guidePage()
  if (tab==='Email') email.page()
  if (tab==='Docs') docsPage()
  if (tab==='Dependencies') graph()
  if (active.id==='search' && $('#search')) {$('#search').focus();$('#search').setSelectionRange(cursor,cursor)}
}
const docLink = d => `<a class="line" href="docs/_board/${board.docs.indexOf(d)+1}">${esc(d.title)}<small>${facts([d.author.person,when(d.at)])}</small></a>`
function docsPage() {
  main.innerHTML=`<div class="reading"><div class="spread"><h1>Drafts</h1><a href="docs/">Read the docs</a></div>
    <p>A draft is private until you publish it to everyone on this project. Check it for private details first.</p>
    ${button('New page','draft')}
    ${all(board.drafts,d=>`<section><h2>${esc(d.title)}</h2>${d.items.some(item)?`<p>About ${all(d.items.filter(item),id=>button(item(id).title,'open',id,'ref')+' ')}</p>`:''}
    <pre>${esc(d.text)}</pre>
    <div class="row actions">${button('Publish','publish',d.ref,'primary')}${button('Discard','discard',d.ref)}</div></section>`)}
    ${board.docs.length?`<section><h2>Published</h2>${all(board.docs,docLink)}</section>`:''}</div>`
}
// Keep the last drawing, so revisits and unrelated board changes do not draw it again.
let drawn={}
async function graph() {
  const source=rebuildGraph(board).mermaid
  if (!$('#graph')) main.innerHTML='<h1>Dependencies</h1><p>An arrow points from what comes first to what waits for it.</p><div class="row zoom"></div><div class="prose" id="graph"><div class="drawing"></div></div><section id="stuck"></section>'
  const stuck=board.items.filter(i=>i.blockedBy.length && i.stage!=='Done')
  $('#stuck').innerHTML=stuck.length ? '<h2>Waiting</h2>'+all(stuck,i=>`<button class="line" data-do="open" data-id="${i.id}"><span>${esc(i.title)}<small>${plain(waiting(i.blockedBy))}</small></span></button>`) : ''
  const container=$('#graph'), drawing=container.firstElementChild
  if (drawing.dataset.source===source) return
  drawing.dataset.source=source
  drawing.innerHTML ||= drawn.svg || '<p>Drawing the graph…</p>'
  if (drawn.source!==source) {
    await (await import('./diagrams.js')).renderDiagrams()
    if (!container.isConnected || drawing.dataset.source!==source) return
    if (drawing.dataset.error) return drawing.innerHTML='<p>The graph could not be drawn. Reload to try again.</p>'
    drawn={source,svg:drawing.innerHTML,zoom:drawn.zoom}
  }
  const svg=drawing.querySelector('svg'), width=svg.viewBox.baseVal.width
  const resize=zoom=>{
    drawn.zoom=zoom && Math.max(.1,Math.min(4,zoom))
    svg.style.minWidth='0'
    svg.style.maxWidth='none'
    svg.style.width=drawn.zoom ? width*drawn.zoom+'px' : `min(100%,${width}px)`
  }
  const now=()=>svg.getBoundingClientRect().width/width
  $('.zoom').replaceChildren(...[['Zoom out','zoom-out',()=>now()*.8],['Zoom in','zoom-in',()=>now()*1.25],['Fit','maximize',()=>0],['Actual size','scan',()=>1]].map(([label,sign,zoom])=>{
    const control=document.createElement('button')
    control.innerHTML=icon(sign)+label
    control.onclick=()=>resize(zoom())
    return control
  }))
  resize(drawn.zoom)
}

function show(title,html,id,mode='form') {
  focusId=id
  document.body.append($('#toast'))
  stepGrid?.destroy()
  stepGrid=null
  dialog.dataset.mode=mode
  dialog.closedBy=mode==='detail'?'any':'closerequest'
  dialog.innerHTML=`<div class="top"><h1 id="dialogtitle">${esc(title)}</h1><button type="button" class="link" data-do="close" aria-label="Close">${icon('x')}</button></div>${html}`
  if (!dialog.open) dialog.showModal()
  dialog.scrollTop=0
}
function issueLink(issue) {
  const [repo,n]=issue.split('#')
  return `<a rel="noreferrer" target="_blank" href="https://github.com/${esc(board.repos[repo].github)}/issues/${n}">${esc(issue)}</a>`
}
function stepRow(c) {
  const waits=c.stage==='Done' ? [] : prerequisites(c.blockedBy)
  const why=c.stage==='Done' ? '' : waiting(c.blockedBy.filter(b=>!waits.includes(b)))
  return `<li class="step" data-do="open" data-id="${c.id}" style="--tone:${colors[state(c)]}">
    <span class="dot" role="img" aria-label="${esc(state(c))}">${mark(marks[state(c)])}</span>
    <div><button data-do="open" data-id="${c.id}">${esc(c.title)}${lock(c)}${joint(c)}</button>
      <div class="note">${why?refs(esc(why)):refsIn(c.progressHtml || c.contextHtml || '')}</div></div>
    <small><span class="who">${esc(claim(c))}${faces(c)}</span>${waits.length?`<span class="waits">${mark(clock)} Waiting on ${waits.slice(0,2).map(n=>titled(c,n)).join(', ')+(waits.length>2?` and ${waits.length-2} more`:'')}</span>`:''}</small></li>`
}
function detail(id,refresh=false) {
  const i=item(id)
  if (!i) return dialog.close()
  const list=parts(i.id)
  const history=board.activity.filter(a=>a.id===i.id)
  const hand=history.findLast(a=>a.action==='handoff')
  const author=i.author.person===board.me.person
  const eligible=!i.group && !i.owner && i.stage!=='Done' && !i.blockedBy.length && (!i.assignees.length || i.assignees.includes(board.me.person)) &&
    (!i.keptBy?.length || i.keptBy.includes(board.me.person+' · '+i.sharedWith))
  const agents=board.agents.filter(a=>a.person===board.me.person)
  const targets=[...board.people.map(person=>({person})),...board.agents]
  const scroll=dialog.scrollTop, draft=dialog.querySelector('[name=text]')?.value || ''
  const typing=dialog.contains(document.activeElement) && document.activeElement.name==='text'
  const open=refresh ? [...dialog.querySelectorAll('details')].map(d=>d.open) : []
  const comments=history.filter(a=>a.action==='note'), log=history.filter(a=>a.action!=='note')
  const done=list.filter(c=>c.stage==='Done').length
  // The question has a card of its own.
  const waits=i.blockedBy.filter(b=>!b.startsWith('Decision from '))
  const pages=board.docs.filter(d=>[i,...list].some(c=>d.items.includes(c.id)))
  show(i.title,`
    <div class="row meta"><select id="stage" aria-label="Status" style="color:${colors[lane(i)]}">${all(stages,s=>`<option ${s===lane(i)?'selected':''}>${s}</option>`)}</select>
      <small>${facts([list.length && `${done} of ${list.length} done`,i.number && 'Step '+i.number,points(i),i.scope.join(', '),list.length ? claims(list) : claim(i),i.until && 'until '+when(i.until)])}</small></div>
    ${i.sharedWith?`<p class="notice">${crest(i.sharedWith)} Shared with ${esc(i.sharedWith)}. ${board.links.find(l=>l.name===i.sharedWith)?.late?'<span class="warn">The boards are out of step right now.</span>':'People there see its title, description, progress and comments.'}</p>`:''}
    ${crew(i).length?`<div class="row crew"><small>Working on it</small>${all(crew(i),a=>`<span title="${signed(a)}">${face(a)} ${esc(a.agent)}</span>`)}</div>`:''}
    ${item(i.parent)?`<button type="button" class="link back" data-do="open" data-id="${i.parent}">${icon('chevron-left')}${esc(item(i.parent).title)}</button>`:''}
    ${i.contextHtml?`<div class="prose">${refsIn(i.contextHtml)}</div>`:''}
    ${waits.length && i.stage!=='Done'?`<p class="notice bad">${blocked({...i,blockedBy:waits})}</p>`:''}
    ${i.decision?question(i):''}
    ${all(i.warnings.filter(w=>i.stage!=='Done' && !list.some(c=>c.id===w.id)),w=>`<p class="notice warn">Touches ${esc(w.paths.join(', '))}, like ${button(w.title,'open',w.id,'ref')}</p>`)}
    ${list.length?`<ol class="steps">${all(list,stepRow)}</ol>`:''}
    ${i.progressHtml?`<h2>Progress</h2><div class="prose">${refsIn(i.progressHtml)}</div>`:''}
    ${hand?'<h2>Handoff</h2>'+entries(handoff,hand):''}
    ${i.doneWhen?`<h2>Done when</h2><p>${refs(esc(i.doneWhen))}</p>`:''}
    ${i.issues.length||i.links?.length||i.tags.length?`<div class="row">${all(i.issues,issueLink)}${all(i.links||[],l=>`<a rel="noreferrer" href="${esc(l.url)}">${esc(l.title)}</a>`)}${all(i.tags,t=>`<span class="badge">${esc(t)}</span>`)}</div>`:''}
    ${i.emails?.length?`<h2>Emails</h2>${all(i.emails,m=>`<div class="line letter">${m.gone?'<span>This email is no longer here</span>':`<button class="link" data-do="mail" data-id="${m.id}">${icon('mail')}<span><b>${esc(m.subject)}</b> <small>${facts([m.from.name || m.from.address,when(m.at),m.whole && m.count>1 && m.count+' emails'])}</small><small class="cut">${esc(m.text)}</small></span></button>`}<button class="link" data-do="detach" data-id="${id}/${m.id}" title="Take it off this task" aria-label="Take it off this task">${icon('x')}</button></div>`)}`:''}
    ${pages.length?`<h2>Docs</h2>${all(pages,docLink)}`:''}
    <div class="row actions">
    ${eligible?button(i.assignees.length?'Start':'Claim','claim',id,'primary',icon(i.assignees.length?'play':'hand')):''}
    ${i.mine?button('Post update','progress',id,'primary')+button('Finish','finish',id)+button('Hand off','handoff',id)+button('Pause or ask','hold',id):''}
    ${!i.group && i.stage!=='Done' && holders(i).includes(board.me.person)?button('Open to others','release',id):''}
    ${author && !i.parent && !i.owner && i.stage!=='Done'?button('Add step','part',id):''}
    ${author && !i.group && (!i.owner || i.mine) && i.stage!=='Done'?button('Edit','edit',id):''}
    ${author && !i.sharedWith?button(i.confidential?'Show to all agents':'Make confidential','private',id,'',icon(i.confidential?'lock-open':'lock')):''}
    ${author && i.confidential?button(i.hideTitle?'Show title to agents':'Hide title from agents','title',id,'',icon(i.hideTitle?'eye':'eye-off')):''}
    ${i.sharedWith?button('Stop sharing','unshare',id):i.confidential?'':all(board.links,l=>button('Share with '+l.name,'share',id+'/'+l.name,'',crest(l.name)))}
    ${author?button('Remove','remove-item',id,'danger'):''}
    </div>
    ${i.sharedWith?`<details><summary>Is this already on the board?</summary><p>Pick the one that was here before. It goes on with the shared title and description, and this copy disappears.</p>
    ${form('same','<select aria-label="The same task" name="into" required><option value="">Choose</option>'+all(board.items.filter(o=>o.id!==id && !o.sharedWith && !o.confidential && o.stage!=='Done' && !(list.length && o.parent)).sort((a,b)=>a.title.localeCompare(b.title)),o=>`<option value="${o.id}">${esc(o.title)}${o.parent?' · '+esc(item(o.parent)?.title):''}</option>`)+'</select>','Join them',id)}</details>`:''}
    ${(eligible || i.mine) && agents.length?`<details><summary>Reserve for my agent</summary>${form('reserve','<select aria-label="Agent thread" name="thread">'+options(agents.map(a=>a.thread))+'</select>','Reserve',id)}</details>`:''}
    ${i.confidential && i.grants?`<details><summary>Which agents of others can read this</summary>
    ${all(i.grants,g=>`<div class="line">${esc(g.thread || g.person)} ${button('Remove','remove',i.grants.indexOf(g))}</div>`)}
    ${form('access','<select aria-label="Access target" name="target">'+all(targets,a=>`<option value="${esc(JSON.stringify({person:a.person,thread:a.thread}))}">${esc(a.person)} · ${esc(a.thread || 'all agents marked for confidential work')}</option>`)+'</select>','Grant access',id)}</details>`:''}
    ${i.mentionedBy?.length?'<h2>Mentioned in</h2>'+all(i.mentionedBy,n=>button(item(n).title,'open',n,'line')):''}
    <h2>Comments</h2>${comments.length?activity(comments):''}
    ${form('note',`<textarea name="text" required aria-label="Comment" placeholder="Write a comment. Type #${i.id} to link this item from another one.">${esc(refresh?draft:'')}</textarea>`,'Comment',id)}
    ${log.length?`<details><summary>History</summary>${activity(log)}</details>`:''}`,i.id,'detail')
  $('#dialogtitle').insertAdjacentHTML('beforeend',lock(i))
  $('#stage').onchange=e=>Promise.resolve(setStage(id,e.target.value)).catch(e=>toast(e.message))
  if (list.length) stepGrid=sortable('.steps',{dragAxis:'y',layoutOnInit:true,layoutDuration:reduced},dropped=>{
    const order=ids(stepGrid), moved=Number(dropped.getElement().dataset.id)
    return move({id:moved,before:order[order.indexOf(moved)+1]})
  })
  if (refresh) {
    dialog.querySelectorAll('details').forEach((d,n)=>d.open=open[n])
    if (typing) dialog.querySelector('[name=text]').focus()
    dialog.scrollTop=scroll
  }
}

function find(id) {
  const i=item(id), home=i && item(i.parent)
  if (!i || !home) return i && detail(id)
  if (!dialog.open || dialog.dataset.mode!=='detail' || focusId!==home.id) detail(home.id)
  const row=dialog.querySelector(`.step[data-id="${id}"]`)
  row.scrollIntoView({block:'center',behavior:reduced?'smooth':'instant'})
  row.querySelector('button').focus({preventScroll:true})
  row.classList.remove('found')
  row.offsetWidth
  row.classList.add('found')
}

function editor(i={},parent) {
  const list = key => (i[key] || []).join(', ')
  const text=field('title','Title, visible to everyone',i.title)+field('context','What is this about, and where to start',i.context,'area')+
    field('doneWhen','Done when',i.doneWhen,'area')+field('scope','Repos or paths, separated by commas',list('scope') || parent?.scope.join(', '),'text','required list="repos"')+
    '<datalist id="repos">'+options(Object.keys(board.repos))+'</datalist>'+field('points','Difficulty, 1 to 10',i.id ? i.points : 3,'number','required min="1" max="10"')+
    `<details><summary>More options</summary><div class="form">${field('tags','Tags',list('tags'),'text','')}${field('assignees','Assign to · '+board.people.join(', '),list('assignees'),'text','')}`+
    field('blockers','Waits for · item numbers',list('blockers'),'text','')+field('issues','GitHub issues · repo#number',list('issues'),'text','')+
    (i.id?'':'<label class="row"><input type="checkbox" name="confidential"> Confidential, hidden from agents that are not marked for it</label>')+'</div></details>'+
    (parent?`<input type="hidden" name="parent" value="${parent.id}">`:'')
  show(i.id?'Edit':parent?'Add step to '+parent.title:'New task',form(i.id?'edit_task':'create_task',text,'Save',i.id),i.id || parent?.id)
}

async function action(name,args) {
  const result = await post(name,args)
  if (name==='create_task' && pending) {
    await post('attach',{id:result.id,...pending})
    pending=null
  }
  if (name==='login') {
    $('#login').reset()
    await connect()
    // On a shared board this happens once, on the first visit.
    if (board?.access) $('nav [data-id=Guide]').click()
    return
  }
  if (['register','connect'].includes(name)) main.querySelector(`form[data-action=${name}]`)?.reset()
  board = await post('board',{})
  render()
  if (result.token) return show('Token for '+(args.agent||args.board),`<p>Shown once. ${args.board?'It belongs in the file for link.mjs, see the setup guide. Never give it to an agent.':'Store it in your client’s secret manager.'}</p><code>`+esc(result.token)+'</code>')
  if (name==='mail_add') {
    dialog.close()
    return toast('Signed in. The board reads the inbox now')
  }
  if (name==='attach') toast('Added to “'+item(result.id).title+'”')
  if (result.id && name!=='move' && name!=='attach') {
    if (name==='note' && dialog.querySelector('[name=text]')?.value===args.text) dialog.querySelector('[name=text]').value=''
    detail(result.id,dialog.dataset.mode==='detail' && focusId===result.id)
  }
  else dialog.close()
  if (result.reminder) toast(result.reminder)
}

dialog.addEventListener('change',event=>{
  if (event.target.value==='own') event.target.closest('fieldset').querySelector('textarea').focus()
})
document.addEventListener('submit',async event=>{
  event.preventDefault()
  const el=event.target
  const name=el.dataset.action || 'login'
  let args=Object.fromEntries(new FormData(el))
  if (el.dataset.id) args.id=Number(el.dataset.id)
  if (name==='create_task'||name==='edit_task') {
    args.points=Number(args.points)
    if (args.parent) args.parent=Number(args.parent)
    for (const k of ['tags','scope','issues','assignees','blockers']) args[k]=split(args[k])
    args.blockers=args.blockers.map(Number)
    if (el.elements.confidential) args.confidential=el.elements.confidential.checked
  }
  if (name==='handoff' && !args.to) delete args.to
  if (name==='register') {
    args.confidential=args.confidential==='yes'
    if (!args.thread.trim()) delete args.thread
  }
  if (name==='draft_docs') args.items=split(args.items).map(Number)
  if (name==='hold') {
    const choices=args.choices.split('\n').map(c=>c.trim()).filter(Boolean)
    if (choices.length && args.decision.trim()) Object.assign(args,{questions:[{question:args.decision,choices}],decision:''})
    for (const k of ['reason','decisionFor','decision','choices']) if (!args[k] || k==='choices') delete args[k]
  }
  if (name==='answer' && item(args.id)?.questions) {
    const answers=item(args.id).questions.map((q,n)=>!q.choices || args['q'+n]==='own' ? args['own'+n].trim() : q.choices[args['q'+n]])
    if (!answers.every(Boolean)) return toast('Write your own answer, or pick another one')
    args={id:args.id,text:answers.length>1 ? answers.map((a,n)=>`${n+1}. ${a}`).join('\n') : answers[0]}
  }
  if (name==='move' && args.before) args.before=Number(args.before)
  if (name==='same') args.into=Number(args.into)
  if (name==='mail_add') for (const k of ['host','user']) if (!args[k].trim()) delete args[k]
  if (name==='attach') {
    const mail=Number(args.mail), whole=args.whole==='yes'
    if (args.task==='new') {
      pending={mail,whole}
      return editor({title:email.subject(mail).slice(0,120)})
    }
    args={id:Number(args.task),mail,whole}
  }
  if (name==='access') args={id:args.id,...JSON.parse(args.target),allow:true}
  event.submitter.disabled=true
  try { if (name==='preview') await preview(args.file); else await action(name,args) } catch(e) { toast(e.message) }
  finally { event.submitter.disabled=false }
})

dialog.onclose=()=>{
  // This runs late. By now the next one may be open.
  if (dialog.open) return
  pending=null
  document.body.append($('#toast'))
  dialog.replaceChildren()
  focusId=null
}
const newTab = event => event.target.closest('a') && (event.ctrlKey || event.metaKey || event.shiftKey)
document.addEventListener('click',async event=>{
  const el=event.target.closest('[data-do]')
  if (!el || justDragged || event.target.closest('.step a:not(.ref)')) return
  if (newTab(event)) return
  const {do:cmd,id:key}=el.dataset, id=Number(key)
  try {
    if (cmd==='tab') {
      if (key==='Docs') return location.assign('docs/')
      tab=key
      history.replaceState(null,'','#'+tab)
      return render()
    }
    if (cmd==='guide') {
      guide=key
      render()
      return scrollTo(0,0)
    }
    if (cmd==='tab-drafts') {
      tab='Docs'
      history.replaceState(null,'','#Docs')
      return render()
    }
    if (cmd==='copy') {
      await navigator.clipboard.writeText(el.closest('.copy').querySelector('pre').textContent)
      return toast('Copied')
    }
    if (cmd==='logout') {
      if (board?.access==='cloudflare') return location.assign('/cdn-cgi/access/logout')
      await fetch('logout',{method:'POST'})
      return showLogin()
    }
    if (cmd==='view') {
      steps=key==='steps'
      saved('steps',steps)
      return render()
    }
    if (cmd==='account') return show('Your name','<p>Everyone on this board sees it on what you claim, finish and write.</p>'+form('rename',field('name','Name',board.me.person,'text','required maxlength="64" autocomplete="nickname"'),'Save')+
      (board.access==='tailscale'?'':'<div class="row actions">'+button(board.local?'Switch person':'Sign out','logout')+'</div>'))
    if (cmd==='close') return dialog.close()
    if (cmd==='open') return detail(id)
    if (cmd==='find') {
      event.preventDefault()
      return find(id)
    }
    if (cmd==='new') return editor()
    if (cmd==='part') return editor({},item(id))
    if (cmd==='edit') return editor(item(id))
    if (cmd==='answer') return show('Your answer',form(cmd,item(id).questions ? all(item(id).questions,picks) : field('text',item(id).decision,'','area'),'Save',id),id)
    if (cmd==='hold') return show('Pause or ask',form(cmd,'<label>State<select name="state">'+options(['Paused','Blocked','Open'])+'</select></label>'+field('reason','Reason for pause or block','','area','')+field('decisionFor','Decision needed from','','text','')+field('decision','Question · required for Open','','area','')+field('choices','Answers to pick from, one per line · optional','','area',''),'Release claim',id),id)
    if (cmd==='import') return show('Preview steps',form('preview','<input type="file" aria-label="Steps JSON" name="file" accept=".json" required>','Preview'))
    if (cmd==='draft') return show('New page',form('draft_docs',field('title','Title')+field('text','Everything worth keeping, in Markdown','','area','required rows="14"')+field('items','About these items · numbers, separated by commas','','text',''),'Save as draft'))
    if (cmd==='handoff') return show('Hand off',form(cmd,`<label>To<select name="to"><option value="">Anyone who can take it</option>${options(board.people.filter(name=>name!==board.me.person))}</select></label>`+all(Object.entries(handoff),([k,v])=>field(k,v,'','area')),'Hand off',id),id)
    if (cmd==='finish') return show('Check completion','<p>'+esc(item(id).doneWhen)+'</p>'+form(cmd,field('tested','How did you verify it?','','area'),'Mark done',id),id)
    if (cmd==='release') return show('Open to others','<p>Anyone can claim it after this. Write down everything a person or agent outside your team needs to carry on without asking you: where it stands, where the work is, how to check it and the first step.</p>'+form(cmd,field('text','What they need to know',item(id).progress,'area','required rows="8"'),'Open to others',id),id)
    if (cmd==='progress') return show('Post progress',form(cmd,field('text','What changed?','','area'),'Update and renew claim',id),id)
    if (cmd==='export'||cmd==='markdown') {
      const a=document.createElement('a')
      const {drafts,agentAccess,...visible}=board
      const text=cmd==='markdown'?(await post('markdown',{})).markdown:JSON.stringify(visible,null,2)
      a.href=URL.createObjectURL(new Blob([text],{type:'text/plain'}))
      a.download=cmd==='markdown'?'steps.md':'work-board.json'
      a.click()
      return setTimeout(()=>URL.revokeObjectURL(a.href),1000)
    }
    if (cmd==='clearance') {
      const agent=board.agents.find(a=>a.thread===key)
      if (confirm(agent.confidential?'Hide confidential work from '+agent.agent+'? It keeps what it has already read.':'Let '+agent.agent+' see all your confidential work, in chats that are for it, and closed pages?')) await action(cmd,{thread:key,confidential:!agent.confidential})
      return
    }
    if (cmd==='revoke' && confirm('Revoke this token and release its claims?')) return await action(cmd,{thread:key})
    if (cmd==='remove') return await action('access',{id:focusId,...item(focusId).grants[id],allow:false})
    if (cmd==='publish'||cmd==='discard') {
      if (confirm(cmd==='publish'?'Share this exact draft with the project? Check it contains no confidential or private details.':'Discard this private draft?')) await action(cmd,{ref:key})
    }
    if (cmd==='private') {
      const open=item(id).confidential
      if (confirm(open?'Every agent on this project will be able to read this, with its comments and history. Continue?':
        'The agents of others will only see the title, and so will yours that are not marked for confidential work. People can read it. Continue?')) await action('edit_task',{id,confidential:!open})
    }
    if (cmd==='remove-item' && confirm('Take “'+item(id).title+'”'+(item(id).group?' and its steps':'')+' off the board? Recorded decisions stay in the docs.')) await action('remove',{id})
    if (cmd==='mail') {
      dialog.close()
      tab='Email'
      history.replaceState(null,'','#Email')
      render()
      return email.show(id)
    }
    if (cmd==='mail-copy') {
      await navigator.clipboard.writeText('mail#'+key)
      return toast('Copied mail#'+key+'. Paste it into a comment or a description')
    }
    if (cmd==='mail-task') {
      const mail=parseInt(key), open=board.items.filter(i=>i.stage!=='Done').sort((a,b)=>a.title.localeCompare(b.title))
      return show('Add to a task',`<p>Whoever can read the task can read the email there, agents included. It stays on this board, even if the task is shared with another one.</p>`+form('attach',
        `<input type="hidden" name="mail" value="${mail}"><label>Task<select name="task" required><option value="">Choose</option><option value="new">New task from this email</option>${all(open,i=>`<option value="${i.id}">${esc(i.title)}${i.parent && item(i.parent)?' · '+esc(item(i.parent).title):''}</option>`)}</select></label>
        <label>What goes along<select name="whole"><option value="yes" ${key.endsWith('/all')?'selected':''}>The whole conversation, with later answers</option><option value="no" ${key.endsWith('/all')?'':'selected'}>Only this email</option></select></label>`,'Add'))
    }
    if (cmd==='inbox-add') return show('Sign in to an inbox','<p>Everyone on this board can read it from then on. Nobody can write from here.</p>'+email.signIn())
    if (cmd==='inbox-remove') {
      if (confirm('Sign out of this inbox? Its emails disappear from this board, also from tasks. The mailbox itself stays as it is.')) await action('mail_remove',{id})
      return
    }
    if (cmd==='detach') return await action(cmd,{id:parseInt(key),mail:Number(key.split('/')[1])})
    if (/^(inbox|talk)/.test(cmd)) return await email.click(cmd,key)
    if (cmd==='share') {
      const [n,link]=[parseInt(key),key.slice(key.indexOf('/')+1)], i=item(n), open=parts(n).filter(c=>!c.confidential).length
      if (confirm(`Share “${i.title}” with ${link}?\n\nPeople there will read its title, description, “done when” and status${open?`, and the same of its ${open} open step${open===1?'':'s'}`:''}. From now on also new progress, comments and handoffs. Earlier ones stay here.\n\nCheck the description for things they should not know.`)) await action(cmd,{id:n,link})
      return
    }
    if (cmd==='unshare' && confirm('Stop sharing? Both boards keep their copy, and from now on each goes its own way. What they have read stays with them.')) await action(cmd,{id})
    if (cmd==='disconnect' && confirm('Disconnect '+key+'? Shared tasks stay on both boards, but no longer follow each other.')) await action(cmd,{link:key})
    if (cmd==='title') await action('edit_task',{id,hideTitle:!item(id).hideTitle})
    if (cmd==='claim') await action(cmd,{id})
  } catch(e) {toast(e.message)}
})
// Someone who was here before sees the bar at once, while the board loads.
if (saved('person')) {
  $('#workspace').hidden=false
  topBar(saved('person'))
}
connect()

async function preview(file) {
  const data=JSON.parse(await file.text())
  const report=await post('steps',{...data,apply:false})
  show('Review import',entries({created:'Created',changed:'Changed',unchanged:'Unchanged',conflicts:'Conflicts'},
    Object.fromEntries(Object.entries(report).map(([key,rows])=>[key,rows.join(', ')||'None'])))+
    (report.conflicts.length?'<p class="bad">Resolve conflicts before importing.</p>':`<button id="apply">${glyph('apply')}Apply import</button>`))
  if ($('#apply')) $('#apply').onclick=async()=>{
    try {
      const result=await post('steps',{...data,apply:true})
      if (result.conflicts.length) return toast('Board changed. Preview again.')
      dialog.close()
      toast('Import complete')
    } catch(e) {toast(e.message)}
  }
}
