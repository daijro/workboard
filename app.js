import Muuri from './muuri.js'
import { state, lane, stages, colors, waiting, prerequisites, rebuildGraph } from './graph.js'
// Muuri's default packer uses a blob worker, which our content security policy refuses.
Muuri.defaultPacker = new Muuri.Packer()
const $ = selector => document.querySelector(selector)
const main = $('main'), dialog = $('dialog')
const esc = value => String(value ?? '').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const all = (list,fn) => list.map(fn).join('')
const split = value => value.split(',').map(s => s.trim()).filter(Boolean)
const tabs = ['Board','Dependencies','Docs','Activity','Agents']
const handoff = {done:'What’s done',left:'What’s left',tested:'How it was tested',risks:'Risks',branchOrPR:'Branch or PR',next:'Next step'}
const item = id => board.items.find(i => i.id === Number(id))
const who = a => (a.agent==='Web' ? [a.person] : [a.person,a.agent,a.thread]).map(esc).join(' · ')
const when = time => new Date(time).toLocaleString([], {month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'})
const button = (label,action,id='',cls='') => `<button type="button" class="${cls}" data-do="${action}" data-id="${esc(id)}">${esc(label)}</button>`
const field = (name,label,value='',type='text',extra='required') => `<label>${esc(label)}${type==='area'
  ? `<textarea name="${name}" ${extra}>${esc(value)}</textarea>`
  : `<input name="${name}" type="${type}" value="${esc(value)}" ${extra}>`}</label>`
const form = (action,html,label,id='') => `<form data-action="${action}" data-id="${id}">${html}<button>${label}</button></form>`
const options = list => all(list,s => `<option>${esc(s)}</option>`)
const parts = id => board.items.filter(i => i.parent===id).sort((a,b)=>a.rank-b.rank)
const icon = path => `<svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="${path}"/></svg>`
const clock = 'M8 2a6 6 0 1 0 0 12A6 6 0 0 0 8 2zM8 5v3.2l2 1.3'
const marks = {Open:'M8 7.5v1',Done:'M4 8.3l2.7 2.7L12 5.5','In progress':'M6 4.5l5 3.5-5 3.5z',Blocked:clock,Paused:'M6 5v6M10 5v6',Review:'M8 4l4 4-4 4-4-4z','Needs user':'M6 6.3a2 2 0 1 1 2.6 1.9c-.4.2-.6.5-.6 1M8 11.4v.2'}
const points = i => i.points ? i.points+(i.points===1?' point':' points') : ''
const holders = i => i.owner ? [i.owner.person] : i.assignees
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
const facts = list => esc(list.filter(Boolean).join(' · '))
// Sits behind a title. The words are there for a mouse and for screen readers.
const lock = i => i.confidential ? `&nbsp;<span class="lock" role="img" aria-label="Confidential" title="${i.hideTitle?'Confidential. Others do not see the title either.':'Confidential. Others only see the title.'}">${icon('M3.5 7.5h9v6h-9zM5.5 7.5V5a2.5 2.5 0 0 1 5 0v2.5')}</span>` : ''
const badge = i => `<span class="state" style="color:${colors[state(i)]}">${esc(state(i))}</span>`
// A reason may say "step 26". Add that step's title, so it can be read on its own.
const named = text => esc(text).replace(/\bstep (\d+)\b/gi,(raw,n)=>{
  const step=board.items.find(i=>i.number===n)
  return step ? `${raw}, ${esc(step.title)}` : raw
})
const saved = (key,value) => {
  try {
    if (value===undefined) return JSON.parse(localStorage.getItem(key))
    localStorage.setItem(key,JSON.stringify(value))
  } catch { return null }
}
let board, stream, focusId, search='', tag='', toastTimer, steps=saved('steps')===true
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
  $('#project').textContent=board.name===board.brand ? '' : board.name
  $('header strong').textContent=document.title=board.brand
  render()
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
    board = JSON.parse(event.data)
    $('#status').textContent='Live'
    $('#status').className=''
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

function tile(i) {
  const list = parts(i.id), done = list.filter(c=>c.stage==='Done').length
  const claimed = list.length ? claims(list) : claim(i)
  const questions = [i,...list].filter(c=>c.decision)
  const overlap = i.stage==='Done' ? [] : i.warnings.filter(w=>!list.some(c=>c.id===w.id))
  const above = [steps && i.parent && item(i.parent)?.title,i.number && 'Step '+i.number]
  return `<div class="slot" data-id="${i.id}"><button class="tile" data-do="open" data-id="${i.id}">
    ${above.some(Boolean)?`<small>${facts(above)}</small>`:''}
    <b>${esc(i.title)}${lock(i)}</b>
    ${list.length?`<span class="meter">${all(stages.toReversed(),s=>{
      const n=list.filter(c=>lane(c)===s).length
      return n?`<i style="flex:${n};background:${s==='Open'?'var(--edge)':colors[s]}"></i>`:''
    })}</span><small>${facts([`${done} of ${list.length} done`,...['In progress','Blocked','Review'].map(s=>{
      const n=list.filter(c=>lane(c)===s).length
      return n && n+' '+s.toLowerCase()
    })])}</small>`:''}
    ${i.blockedBy.length && i.stage!=='Done'?`<span class="why ${lane(i)==='Blocked'?'bad':''}">${named(waiting(i.blockedBy))}</span>`:''}
    ${questions.length?`<span class="why warn">Needs ${esc([...new Set(questions.map(c=>c.decisionFor===board.me.person?'you':c.decisionFor))].join(', '))}</span>`:''}
    ${overlap.length?`<span class="why warn">Overlaps ${esc(overlap.map(w=>w.title).join(', '))}</span>`:''}
    ${i.tags.length?`<span class="row">${all(i.tags,t=>`<span class="badge">${esc(t)}</span>`)}</span>`:''}
    ${claimed||i.points?`<small class="spread"><span>${esc(claimed)}</span><span class="points">${points(i)}</span></small>`:''}
  </button></div>`
}

function drawLanes() {
  grids.splice(0).forEach(g=>g.destroy())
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
  for (const el of document.querySelectorAll('.scroll,.lanes-scroll')) {
    const key=el.closest('.lane')?.dataset.stage || 'across'
    el.scrollTop=el.scrollLeft=scrolls[key] || 0
    el.onscroll=()=>scrolls[key]=el.scrollTop || el.scrollLeft
  }
  $('#restricted').innerHTML=all(board.restricted.filter(t=>t.toLowerCase().includes(search.toLowerCase())),t=>`<p>${esc(t)}${lock({confidential:true})}</p>`)
}

function boardPage() {
  const tags = [...new Set(board.items.flatMap(i=>i.tags))]
  const lapsed = board.notices.findLast(n=>n.action==='claim expired' && board.activity.findLast(a=>a.id===n.id).at===n.at)
  main.innerHTML=`<div class="bar"><h1>Board</h1>
    ${board.items.some(i=>i.group)?`<div class="switch" role="group" aria-label="Show">${button('Tasks','view','','')}${button('Steps','view','steps','')}</div>`:''}
    <div class="grow"></div>
    <input id="search" aria-label="Search work" type="search" value="${esc(search)}" placeholder="Search">
    ${tags.length?`<select id="filter" aria-label="Tag"><option value="">All tags</option>${options(tags)}</select>`:''}
    ${button('New task','new','','primary')}</div>
    ${lapsed?`<p class="notice">An agent stopped reporting, so its work is back with you. Its last progress is saved. ${button(item(lapsed.id).title,'open',lapsed.id,'ref')}</p>`:''}
    ${all(board.items.filter(i=>i.decision && i.decisionFor===board.me.person),i=>`<p class="notice warn">Needs your answer · ${esc(i.decision)} ${button(i.title,'open',i.id,'ref')}</p>`)}
    <div class="lanes-scroll"><div id="lanes"></div></div><div id="restricted"></div>`
  for (const b of main.querySelectorAll('.switch button')) b.setAttribute('aria-pressed',(b.dataset.id==='steps')===steps)
  if (tags.length) {
    $('#filter').value=tag
    $('#filter').onchange=e=>{tag=e.target.value;drawLanes()}
  }
  $('#search').oninput=e=>{search=e.target.value;drawLanes()}
  drawLanes()
}

function entries(labels,values) {
  return '<dl>'+all(Object.entries(labels),([k,label])=>values[k]?`<dt>${esc(label)}</dt><dd>${esc(values[k])}</dd>`:'')+'</dl>'
}
function comment(text) {
  return esc(text).replace(/(^|\s)#([1-9]\d*)\b/g,(raw,space,id)=>
    item(id) ? space+button('#'+id+' '+item(id).title,'open',id,'ref') : raw)
}
function activity(list) {
  return all(list.toReversed(),a=>`<article class="entry"><div class="spread"><span><b>${esc(a.action.replaceAll('_',' '))}</b>
    ${item(a.id) && a.id!==focusId?button(item(a.id).title,'open',a.id,'link'):''}</span><small>${who(a.actor)} · ${when(a.at)}</small></div>
    ${a.thread||a.person?`<p>${facts([a.person,a.thread])}</p>`:''}
    ${a.changed?'<p>'+esc(a.changed.join(', '))+'</p>':''}
    ${a.title?`<p>${esc(a.title)}</p>`:''}${a.text && a.action!=='import step'?`<p>${a.action==='note'?comment(a.text):esc(a.text)}</p>`:''}${a.tested?entries(handoff,a):''}</article>`) || '<p>Nothing yet</p>'
}
function agentsPage() {
  main.innerHTML=`<div class="reading"><h1>Agents</h1><p>Point an MCP client at <code>${esc(location.href.split(/[?#]/)[0])}mcp</code> with a token from here. Create one for each agent that works at the same time. Two agents with the same token look like one and can take each other’s work.</p>
    ${all(board.agents,a=>`<div class="line"><span>${esc(a.agent)} <small>${facts([a.person,a.thread])}</small></span>${a.person===board.me.person?button('Revoke','revoke',a.thread):''}</div>`)}
    ${form('register',field('agent','Name for this agent, like Claude or Reviewer')+field('thread','Session or thread name · optional, shown with its posts','','text','maxlength="64"'),'Create token')}
    <section><h2>Import and export</h2><div class="row">${button('Import steps','import')}${button('Export Markdown','markdown')}${button('Export JSON','export')}</div></section>${board.version?`<p><small>Version ${esc(board.version)}</small></p>`:''}</div>`
}
function render() {
  if (dragging) return
  const agentDraft=main.querySelector('form[data-action=register]')
  const active=document.activeElement
  const cursor=active.selectionStart
  $('#member').textContent=board.me.person
  $('nav').innerHTML=all(tabs,t=>`<button data-do="tab" data-id="${t}" ${tab===t?'aria-current="page"':''}>${t}</button>`)
  if (tab==='Board') boardPage()
  if (tab==='Activity') main.innerHTML='<div class="reading"><h1>Activity</h1>'+activity(board.activity)+'</div>'
  if (tab==='Agents') {
    agentsPage()
    if (agentDraft) main.querySelector('form').replaceWith(agentDraft)
  }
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
  $('#stuck').innerHTML=stuck.length ? '<h2>Waiting</h2>'+all(stuck,i=>`<button class="line" data-do="open" data-id="${i.id}"><span>${esc(i.title)}<small>${named(waiting(i.blockedBy))}</small></span></button>`) : ''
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
  $('.zoom').replaceChildren(...[['Zoom out',()=>now()*.8],['Zoom in',()=>now()*1.25],['Fit',()=>0],['Actual size',()=>1]].map(([label,zoom])=>{
    const control=document.createElement('button')
    control.textContent=label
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
  dialog.innerHTML=`<div class="top"><h1 id="dialogtitle">${esc(title)}</h1><button type="button" class="link" data-do="close" aria-label="Close">${icon('M3 3l10 10M13 3L3 13')}</button></div>${html}`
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
    <span class="dot" role="img" aria-label="${esc(state(c))}">${icon(marks[state(c)])}</span>
    <div><button data-do="open" data-id="${c.id}">${esc(c.title)}${lock(c)}</button>
      <div class="note">${why?named(why):c.progressHtml || c.contextHtml || ''}</div></div>
    <small>${waits.length?`<span class="waits">${icon(clock)} waiting on ${esc(waits.slice(0,2).join(', ')+(waits.length>2?` and ${waits.length-2} more`:''))}</span>`:''}${esc(claim(c))}</small></li>`
}
function detail(id,refresh=false) {
  const i=item(id)
  if (!i) return dialog.close()
  const list=parts(i.id)
  const history=board.activity.filter(a=>a.id===i.id)
  const hand=history.findLast(a=>a.action==='handoff')
  const author=i.author.person===board.me.person
  const eligible=!i.group && !i.owner && i.stage!=='Done' && !i.blockedBy.length && (!i.assignees.length || i.assignees.includes(board.me.person))
  const agents=board.agents.filter(a=>a.person===board.me.person)
  const targets=[...board.people.map(person=>({person})),...board.agents]
  const scroll=dialog.scrollTop, draft=dialog.querySelector('[name=text]')?.value || ''
  const typing=dialog.contains(document.activeElement) && document.activeElement.name==='text'
  const open=refresh ? [...dialog.querySelectorAll('details')].map(d=>d.open) : []
  const comments=history.filter(a=>a.action==='note'), log=history.filter(a=>a.action!=='note')
  const done=list.filter(c=>c.stage==='Done').length
  const pages=board.docs.filter(d=>[i,...list].some(c=>d.items.includes(c.id)))
  show(i.title,`
    <div class="row meta"><select id="stage" aria-label="Status" style="color:${colors[lane(i)]}">${all(stages,s=>`<option ${s===lane(i)?'selected':''}>${s}</option>`)}</select>
      <small>${facts([list.length && `${done} of ${list.length} done`,i.number && 'Step '+i.number,points(i),i.scope.join(', '),list.length ? claims(list) : claim(i),i.until && 'until '+when(i.until)])}</small></div>
    ${item(i.parent)?`<button type="button" class="link back" data-do="open" data-id="${i.parent}">${icon('M10 3.5 5.5 8l4.5 4.5')}${esc(item(i.parent).title)}</button>`:''}
    ${i.contextHtml?`<div class="prose">${i.contextHtml}</div>`:''}
    ${i.blockedBy.length && i.stage!=='Done'?`<p class="notice bad">${named(waiting(i.blockedBy))}</p>`:''}
    ${i.decision?`<div class="notice warn"><p>${esc(i.decisionFor===board.me.person?'Needs you':'Needs '+i.decisionFor)} · ${esc(i.decision)}</p>${i.decisionFor===board.me.person?button('Answer','answer',id):''}</div>`:''}
    ${all(i.warnings.filter(w=>i.stage!=='Done' && !list.some(c=>c.id===w.id)),w=>`<p class="notice warn">Touches ${esc(w.paths.join(', '))}, like ${button(w.title,'open',w.id,'ref')}</p>`)}
    ${list.length?`<ol class="steps">${all(list,stepRow)}</ol>`:''}
    ${i.progressHtml?`<h2>Progress</h2><div class="prose">${i.progressHtml}</div>`:''}
    ${hand?'<h2>Handoff</h2>'+entries(handoff,hand):''}
    ${i.doneWhen?`<h2>Done when</h2><p>${esc(i.doneWhen)}</p>`:''}
    ${i.issues.length||i.links?.length||i.tags.length?`<div class="row">${all(i.issues,issueLink)}${all(i.links||[],l=>`<a rel="noreferrer" href="${esc(l.url)}">${esc(l.title)}</a>`)}${all(i.tags,t=>`<span class="badge">${esc(t)}</span>`)}</div>`:''}
    ${pages.length?`<h2>Docs</h2>${all(pages,docLink)}`:''}
    <div class="row actions">
    ${eligible?button(i.assignees.length?'Start':'Claim','claim',id,'primary'):''}
    ${i.mine?button('Post update','progress',id,'primary')+button('Finish','finish',id)+button('Hand off','handoff',id)+button('Pause or ask','hold',id):''}
    ${!i.group && i.stage!=='Done' && holders(i).includes(board.me.person)?button('Open to others','release',id):''}
    ${author && !i.parent && !i.owner && i.stage!=='Done'?button('Add step','part',id):''}
    ${author && !i.group && (!i.owner || i.mine) && i.stage!=='Done'?button('Edit','edit',id):''}
    ${author?button(i.confidential?'Make visible':'Make confidential','private',id):''}
    ${author && i.confidential?button(i.hideTitle?'Show title to others':'Hide title from others','title',id):''}
    ${author?button('Remove','remove-item',id,'danger'):''}
    </div>
    ${(eligible || i.mine) && agents.length?`<details><summary>Reserve for my agent</summary>${form('reserve','<select aria-label="Agent thread" name="thread">'+options(agents.map(a=>a.thread))+'</select>','Reserve',id)}</details>`:''}
    ${i.confidential && i.grants?`<details><summary>Who can read this</summary>
    ${all(i.grants,g=>`<div class="line">${esc(g.thread || g.person)} ${button('Remove','remove',i.grants.indexOf(g))}</div>`)}
    ${form('access','<select aria-label="Access target" name="target">'+all(targets,a=>`<option value="${esc(JSON.stringify({person:a.person,thread:a.thread}))}">${esc(a.person)} · ${esc(a.thread || 'all threads')}</option>`)+'</select>','Grant access',id)}</details>`:''}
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

function editor(i={},parent) {
  const list = key => (i[key] || []).join(', ')
  const text=field('title','Title, visible to everyone',i.title)+field('context','What is this about, and where to start',i.context,'area')+
    field('doneWhen','Done when',i.doneWhen,'area')+field('scope','Repos or paths, separated by commas',list('scope') || parent?.scope.join(', '),'text','required list="repos"')+
    '<datalist id="repos">'+options(Object.keys(board.repos))+'</datalist>'+field('points','Difficulty, 1 to 10',i.id ? i.points : 3,'number','required min="1" max="10"')+
    `<details><summary>More options</summary><div class="form">${field('tags','Tags',list('tags'),'text','')}${field('assignees','Assign to · '+board.people.join(', '),list('assignees'),'text','')}`+
    field('blockers','Waits for · item numbers',list('blockers'),'text','')+field('issues','GitHub issues · repo#number',list('issues'),'text','')+
    (i.id?'':'<label class="row"><input type="checkbox" name="confidential"> Confidential, others see only the title</label>')+'</div></details>'+
    (parent?`<input type="hidden" name="parent" value="${parent.id}">`:'')
  show(i.id?'Edit':parent?'Add step to '+parent.title:'New task',form(i.id?'edit_task':'create_task',text,'Save',i.id),i.id || parent?.id)
}

async function action(name,args) {
  const result = await post(name,args)
  if (name==='login') {$('#login').reset();return connect()}
  if (name==='register') main.querySelector('form')?.reset()
  board = await post('board',{})
  render()
  if (result.token) return show('Token for '+args.agent,'<p>Shown once. Store it in your client’s secret manager.</p><code>'+esc(result.token)+'</code>')
  if (result.id && name!=='move') {
    if (name==='note' && dialog.querySelector('[name=text]')?.value===args.text) dialog.querySelector('[name=text]').value=''
    detail(result.id,dialog.dataset.mode==='detail' && focusId===result.id)
  }
  else dialog.close()
  if (result.reminder) toast(result.reminder)
}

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
  if (name==='register' && !args.thread.trim()) delete args.thread
  if (name==='draft_docs') args.items=split(args.items).map(Number)
  if (name==='hold') for (const k of ['reason','decisionFor','decision']) if (!args[k]) delete args[k]
  if (name==='move' && args.before) args.before=Number(args.before)
  if (name==='access') args={id:args.id,...JSON.parse(args.target),allow:true}
  event.submitter.disabled=true
  try { if (name==='preview') await preview(args.file); else await action(name,args) } catch(e) { toast(e.message) }
  finally { event.submitter.disabled=false }
})

dialog.onclose=()=>{
  document.body.append($('#toast'))
  dialog.replaceChildren()
  focusId=null
}
document.addEventListener('click',async event=>{
  const el=event.target.closest('[data-do]')
  if (!el || justDragged || event.target.closest('.step a')) return
  const {do:cmd,id:key}=el.dataset, id=Number(key)
  try {
    if (cmd==='tab') {
      if (key==='Docs') return location.assign('docs/')
      tab=key
      history.replaceState(null,'','#'+tab)
      return render()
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
    if (cmd==='new') return editor()
    if (cmd==='part') return editor({},item(id))
    if (cmd==='edit') return editor(item(id))
    if (cmd==='answer') return show('Your answer',form(cmd,field('text',item(id).decision,'','area'),'Save',id),id)
    if (cmd==='hold') return show('Pause or ask',form(cmd,'<label>State<select name="state">'+options(['Paused','Blocked','Open'])+'</select></label>'+field('reason','Reason for pause or block','','area','')+field('decisionFor','Decision needed from','','text','')+field('decision','Question · required for Open','','area',''),'Release claim',id),id)
    if (cmd==='import') return show('Preview steps',form('preview','<input type="file" aria-label="Steps JSON" name="file" accept=".json" required>','Preview'))
    if (cmd==='draft') return show('New page',form('draft_docs',field('title','Title')+field('text','Everything worth keeping, in Markdown','','area','required rows="14"')+field('items','About these items · numbers, separated by commas','','text',''),'Save as draft'))
    if (cmd==='handoff') return show('Hand off for review',form(cmd,all(Object.entries(handoff),([k,v])=>field(k,v,'','area')),'Send to review',id),id)
    if (cmd==='finish') return show('Check completion','<p>'+esc(item(id).doneWhen)+'</p>'+form(cmd,field('tested','How did you verify it?','','area'),'Mark done',id),id)
    if (cmd==='release') return show('Open to others','<p>Anyone can claim it after this. Write down everything a person or agent outside your team needs to carry on without asking you: where it stands, where the work is, how to check it and the first step.</p>'+form(cmd,field('text','What they need to know',item(id).progress,'area','required rows="8"'),'Open to others',id),id)
    if (cmd==='progress') return show('Post progress',form(cmd,field('text','What changed?','','area'),'Update and renew claim',id),id)
    if (cmd==='export'||cmd==='markdown') {
      const a=document.createElement('a')
      const {drafts,...visible}=board
      const text=cmd==='markdown'?(await post('markdown',{})).markdown:JSON.stringify(visible,null,2)
      a.href=URL.createObjectURL(new Blob([text],{type:'text/plain'}))
      a.download=cmd==='markdown'?'steps.md':'work-board.json'
      a.click()
      return setTimeout(()=>URL.revokeObjectURL(a.href),1000)
    }
    if (cmd==='revoke' && confirm('Revoke this token and release its claims?')) return await action(cmd,{thread:key})
    if (cmd==='remove') return await action('access',{id:focusId,...item(focusId).grants[id],allow:false})
    if (cmd==='publish'||cmd==='discard') {
      if (confirm(cmd==='publish'?'Share this exact draft with the project? Check it contains no confidential or private details.':'Discard this private draft?')) await action(cmd,{ref:key})
    }
    if (cmd==='private') {
      const open=item(id).confidential
      if (confirm(open?'Everyone on this project will be able to read this, with its comments and history. Continue?':
        'Others will only see the title. Agents need access from you before they can read it, yours too. Continue?')) await action('edit_task',{id,confidential:!open})
    }
    if (cmd==='remove-item' && confirm('Take “'+item(id).title+'”'+(item(id).group?' and its steps':'')+' off the board? Recorded decisions stay in the docs.')) await action('remove',{id})
    if (cmd==='title') await action('edit_task',{id,hideTitle:!item(id).hideTitle})
    if (cmd==='claim') await action(cmd,{id})
  } catch(e) {toast(e.message)}
})
connect()

async function preview(file) {
  const data=JSON.parse(await file.text())
  const report=await post('steps',{...data,apply:false})
  show('Review import',entries({created:'Created',changed:'Changed',unchanged:'Unchanged',conflicts:'Conflicts'},
    Object.fromEntries(Object.entries(report).map(([key,rows])=>[key,rows.join(', ')||'None'])))+
    (report.conflicts.length?'<p class="bad">Resolve conflicts before importing.</p>':'<button id="apply">Apply import</button>'))
  if ($('#apply')) $('#apply').onclick=async()=>{
    try {
      const result=await post('steps',{...data,apply:true})
      if (result.conflicts.length) return toast('Board changed. Preview again.')
      dialog.close()
      toast('Import complete')
    } catch(e) {toast(e.message)}
  }
}
