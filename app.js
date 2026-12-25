import { state, colors, rebuildGraph } from './graph.js'
const $ = selector => document.querySelector(selector)
const main = $('main'), dialog = $('dialog')
const esc = value => String(value ?? '').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const all = (list,fn) => list.map(fn).join('')
const split = value => value.split(',').map(s => s.trim()).filter(Boolean)
const tabs = ['Board','Steps','Decisions','Dependencies','Docs','Activity','Agents']
const stages = ['Open','In progress','Review','Done']
const handoff = {done:'What’s done',left:'What’s left',tested:'How it was tested',risks:'Risks',branchOrPR:'Branch or PR',next:'Next step'}
const sections = {background:'Background',repositories:'Repositories',connections:'Connections',decisions:'Decisions',preferences:'Preferences',verification:'Verification',next:'Next steps'}
const item = id => board.items.find(i => i.id === Number(id))
const who = a => [a.person,a.agent,a.thread].map(esc).join(' · ')
const when = time => new Date(time).toLocaleString([], {month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'})
const button = (label,action,id='',cls='') => `<button type="button" class="${cls}" data-do="${action}" data-id="${esc(id)}">${esc(label)}</button>`
const field = (name,label,value='',type='text',extra='required') => `<label>${esc(label)}${type==='area'
  ? `<textarea name="${name}" ${extra}>${esc(value)}</textarea>`
  : `<input name="${name}" type="${type}" value="${esc(value)}" ${extra}>`}</label>`
const form = (action,html,label,id='') => `<form data-action="${action}" data-id="${id}">${html}<button>${label}</button></form>`
const options = list => all(list,s => `<option>${esc(s)}</option>`)
const parts = id => board.items.filter(i => i.parent===id)
const icon = path => `<svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4"><path d="${path}"/></svg>`
const icons = ['M2 2h12v12H2z','M2 2h12v12H2zM5 8h6M8 5l3 3-3 3','M8 1l7 7-7 7-7-7z','M2 8l4 4 8-9']
const points = i => i.points ? i.points+' pts' : 'Not rated'
const owners = i => (i.assignees.length?i.assignees:i.owners || []).join(', ') || 'Unassigned'
const statusText = i => '<span class="state" style="color:'+colors[state(i)]+'">'+esc(state(i))+'</span>'
const score = i => `<span class="score">${icon('M2 14v-4h2v4zM7 14V7h2v7zM12 14V3h2v11z')}${points(i)}</span>`
let board, stream, focusId, search='', tag='', toastTimer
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
    ? 'Local sandbox · Try Mira or Leon, or enter your own name. Use invented data only.' : 'Enter your project name after signing in through Access.'
  if ($('#login input').type==='password') $('#login input').placeholder='Enter your password'
  $('#login input').focus()
}
async function connect() {
  try { board = await post('board',{}) } catch { return showLogin() }
  const next = new URLSearchParams(location.search).get('next')
  if (/^docs\/[\w./-]*$/.test(next) && !next.includes('..')) return location.replace(next+location.hash)
  $('#signin').hidden=true
  $('#workspace').hidden=false
  $('#org').textContent=location.pathname.split('/')[1]
  $('#project').textContent=board.name
  $('header strong').textContent=document.title=board.brand
  $('#member').textContent=board.me.person+(board.local?' · Switch':' · Sign out')
  render()
  stream = new EventSource('events')
  stream.onerror = () => {
    $('#status').textContent='Reconnecting'
    if (stream.readyState === EventSource.CLOSED) showLogin()
  }
  stream.onmessage = event => {
    board = JSON.parse(event.data)
    $('#status').textContent=board.local ? 'Local · Live' : 'Live'
    render()
    if (dialog.open && focusId) {
      if (!item(focusId)) dialog.close()
      else if (dialog.dataset.mode==='detail') detail(focusId,true)
    }
  }
}

function summary(entry) {
  if (entry.next) return 'Next · '+entry.next
  const source=item(entry.id)
  if (entry.text!==source.progress || !source.progressHtml) return entry.text
  const template=document.createElement('template')
  template.innerHTML=source.progressHtml
  return template.content.textContent
}
function waiting(i) {
  return i.blockedBy.map(b=>/^(Blocked · |Paused · |Decision from )/.test(b)?b:'Blocked by '+b).join(' · ')
}

function tile(i) {
  const list = parts(i.id)
  const names = i.owner || i.completedBy || list.find(c=>c.owner)?.owner
  const warnings = i.stage === 'Done' ? [] : [...new Set(i.warnings.filter(w=>!list.some(c=>c.id===w.id)).flatMap(w=>w.paths))]
  const latest = board.activity.findLast(a=>(a.id===i.id || list.some(c=>c.id===a.id)) && (a.text || a.next))
  return `<button class="tile" data-do="open" data-id="${i.id}">
    <span class="spread"><span class="num quiet">#${i.id}${i.confidential?' · Confidential':''}</span>${score(i)}</span>
    <b>${esc(i.title)}</b>
    ${i.decision || i.stage==='Paused' ? statusText(i):''}
    <span class="row">${all(i.tags,t=>`<span class="badge">${esc(t)}</span>`)}<small>${esc(i.scope.join(', '))}</small></span>
    ${list.length?`<small>Checklist · ${list.filter(c=>c.completedBy).length}/${list.length} done</small>`:''}
    ${latest?`<small class="excerpt">${esc(summary(latest))}</small>`:''}
    ${i.blockedBy.length?`<span class="bad">${esc(waiting(i))}</span>`:''}
    ${warnings.length?`<span class="warn">Overlap · ${esc(warnings.join(', '))}</span>`:''}
    <small>${names?who(names):esc(owners(i))}</small></button>`
}

function lanes() {
  const matches = i => (!tag || i.tags.includes(tag)) && (!search || [i.title,i.context,i.doneWhen,i.phase,i.number,i.progress,i.decision,...i.tags,...i.issues,...i.scope,
    ...board.activity.filter(a=>a.id===i.id).map(a=>[a.text,a.done,a.left,a.tested,a.risks,a.next,a.branchOrPR].join(' '))]
    .join(' ').toLowerCase().includes(search.toLowerCase()))
  const roots = board.items.filter(i=>!i.parent && (matches(i) || parts(i.id).some(matches)))
  $('#lanes').innerHTML = all(stages,(s,n)=>{
    const tasks = roots.filter(i=>(stages.includes(i.stage)?i.stage:'Open')===s)
    return `<section class="lane"><div class="spread"><h3 class="${n===3?'good':''}">${icon(icons[n])}${s}</h3><small>${tasks.length}</small></div>
      ${all(tasks,tile) || '<small>No tasks</small>'}</section>`
  })
  $('#restricted').innerHTML=all(board.restricted.filter(t=>t.toLowerCase().includes(search.toLowerCase())),t=>`<p class="quiet">Restricted · ${esc(t)}</p>`)
}

function boardPage() {
  const tags = [...new Set(board.items.flatMap(i=>i.tags))]
  const notice = board.notices.at(-1)
  main.innerHTML=`<div class="bar"><h1>Project board</h1><div class="grow"></div>
    <input id="search" aria-label="Search work" type="search" value="${esc(search)}" placeholder="Search tasks and notes">
    <select id="filter" aria-label="Tag"><option value="">All tags</option>${options(tags)}</select>
    ${button('+ New task','new')}</div>
    
    <div class="lower"><section><h2>Workload <small>· difficulty points</small></h2>
    <table><thead><tr><th>Person</th><th>Open</th><th>In progress</th><th>Done</th></tr></thead>
    <tbody>${all(board.workload,w=>`<tr><td>${esc(w.person || 'Unassigned')}</td>${all([w.open,w.active,w.done],v=>`<td>${+v.toFixed(1)}</td>`)}</tr>`)}</tbody></table></section>
    <section><h2>Ready for you</h2>${all(board.suggestions,id=>button('#'+id+'  '+item(id).title+' · '+points(item(id)),'open',id,'line')) ||
    '<p class="quiet">No work free of visible conflicts. Check overlaps with the owners.</p>'}
    <p class="quiet">Available to claim with no known overlap in your view.</p></section></div>
    ${notice?`<p class="warn">#${notice.id} · ${notice.action==='finish'?'Finished. Update Docs if decisions changed.':'Claim expired. Last progress saved.'} · ${when(notice.at)}</p>`:''}<div class="lanes" id="lanes"></div><div id="restricted"></div>`
  $('#filter').value=tag
  $('#filter').onchange=e=>{tag=e.target.value;lanes()}
  $('#search').oninput=e=>{search=e.target.value;lanes()}
  lanes()
}

function entries(labels,values) {
  return '<dl>'+all(Object.entries(labels),([k,label])=>values[k]?`<dt>${esc(label)}</dt><dd>${esc(values[k])}</dd>`:'')+'</dl>'
}
function comment(text) {
  return esc(text).replace(/(^|\s)#([1-9]\d*)\b/g,(raw,space,id)=>
    item(id) ? space+button('#'+id+' '+item(id).title,'open',id,'ref') : raw)
}
function activity(list) {
  return all(list.toReversed(),a=>`<article><div class="spread"><b>${esc(a.action.replaceAll('_',' '))} ${a.id?button('#'+a.id,'open',a.id,'link'):''}</b>
    <time>${when(a.at)}</time></div><small>${who(a.actor)}</small>
    ${a.thread||a.person?`<p>${esc([a.person,a.thread].filter(Boolean).join(' · '))}</p>`:''}
    ${a.changed?'<p>'+esc(a.changed.join(', '))+'</p>':''}
    ${a.text?`<p>${a.action==='note'?comment(a.text):esc(a.text)}</p>`:''}${a.tested?entries(handoff,a):''}</article>`)
}
function agentsPage() {
  main.innerHTML=`<div class="reading"><h1>Agents</h1><p>Connect each thread to <code>${esc(location.href.split('#')[0])}mcp</code> over Streamable HTTP.</p>
    ${all(board.agents,a=>`<div class="spread"><p>${who(a)}</p>${a.person===board.me.person?button('Revoke','revoke',a.thread):''}</div>`)}
    <article><h2>Connect a thread</h2><p class="quiet">Each token belongs to one person and one unique thread. Revoking it releases its claims.</p>
    ${form('register',field('agent','Agent name')+field('thread','Thread ID'),'Create token')}</article>
    ${button('Export visible board','export')}</div>`
}
function render() {
  const agentDraft=main.querySelector('form[data-action=register]')
  const active=document.activeElement
  const cursor=active.selectionStart
  $('nav').innerHTML=all(tabs,t=>`<button data-do="tab" data-id="${t}" ${tab===t?'aria-current="page"':''}>${t}</button>`)
  const questions=board.items.filter(i=>i.decision)
  const mine=questions.filter(i=>i.decisionFor===board.me.person)
  if (questions.length) {
    const node=$('nav [data-id=Decisions]')
    node.textContent+=' · '+questions.length
    node.className='attention'
  }
  if (tab==='Board') boardPage()
  if (tab==='Steps') stepsPage()
  if (tab==='Decisions') {
    const list = items => all(items,i=>button('#'+i.id+' '+i.title+' · '+i.decisionFor+' — '+i.decision,'open',i.id,'line')) || '<p class="quiet">Nothing waiting</p>'
    main.innerHTML='<div class="reading"><h1>Waiting for you</h1>'+list(mine)+'<article><h2>Other decisions</h2>'+list(questions.filter(i=>!mine.includes(i)))+'</article></div>'
  }
  if (tab==='Activity') main.innerHTML='<div class="reading"><h1>Activity</h1>'+activity(board.activity)+'</div>'
  if (tab==='Agents') {
    agentsPage()
    if (agentDraft) main.querySelector('form').replaceWith(agentDraft)
  }
  if (tab==='Docs') docsPage()
  if (tab==='Dependencies') graph()
  if (active.id==='search' && $('#search')) {$('#search').focus();$('#search').setSelectionRange(cursor,cursor)}
}
function docsPage() {
  main.innerHTML=`<div class="reading"><div class="spread"><h1>Knowledge transfer</h1><a href="docs/_board/">Read handbook →</a></div>
    <p>Review for private information before publishing to everyone on this project.</p>
    ${button('+ Draft context','draft')}
    ${all(board.drafts,d=>`<article><small>Private draft · ${who(d.author)}</small>${entries(sections,d)}
    <div class="row">${button('Publish to project','publish',d.ref)}${button('Discard','discard',d.ref)}</div></article>`)}
    <article><h2>Published handoffs</h2>${all(board.docs,(d,n)=>`<a class="line" href="docs/_board/${n+7}">${who(d.author)} · ${when(d.at)}</a>`)}</article></div>`
}
async function graph() {
  const {renderDiagrams} = await import('./diagrams.js')
  if (tab!=='Dependencies') return
  main.innerHTML='<h1>Dependencies</h1><p>Solid arrows show prerequisites. Dotted arrows connect checklists and repositories.</p><div class="prose" id="graph"><div class="drawing"></div></div>'
  $('#graph .drawing').textContent=rebuildGraph(board).mermaid
  main.insertAdjacentHTML('beforeend',all(board.items,i=>button('#'+i.id+' '+i.title+' · '+(i.blockedBy.length?waiting(i):state(i)),'open',i.id,'line')))
  const container=$('#graph')
  await renderDiagrams()
  const svg=container.querySelector('svg')
  if (!svg || !container.isConnected) return
  const width=svg.viewBox.baseVal.width
  let zoom=1
  const controls=document.createElement('div')
  controls.className='row'
  const resize=factor=>{
    zoom=Math.max(.1,Math.min(4,factor))
    svg.style.minWidth='0'
    svg.style.maxWidth='none'
    svg.style.width=width*zoom+'px'
  }
  for (const [label,factor] of [['Zoom out',.8],['Zoom in',1.25],['Fit width',0],['Actual size',1]]) {
    const control=document.createElement('button')
    control.textContent=label
    control.onclick=()=>resize(factor===0?container.clientWidth/width:factor===1?1:zoom*factor)
    controls.append(control)
  }
  container.before(controls)
  resize(1)
}

function show(title,html,id,mode='form') {
  focusId=id
  document.body.append($('#toast'))
  dialog.dataset.mode=mode
  dialog.innerHTML=`<div class="spread"><h1 id="dialogtitle">${esc(title)}</h1>${button('Close','close')}</div>${html}`
  if (!dialog.open) dialog.showModal()
  dialog.scrollTop=0
}
function issueLink(issue) {
  const [repo,n]=issue.split('#')
  return `<a rel="noreferrer" target="_blank" href="https://github.com/${esc(board.repos[repo].github)}/issues/${n}">${esc(issue)}</a>`
}
function detail(id,refresh=false) {
  const i=item(id)
  if (!i) return dialog.close()
  const list=parts(i.id)
  const history=board.activity.filter(a=>a.id===i.id)
  const hand=history.findLast(a=>a.action==='handoff')
  const author=i.author.person===board.me.person
  const eligible=!i.group && !i.owner && i.stage!=='Done' && !i.blockedBy.length
  const agents=board.agents.filter(a=>a.person===board.me.person)
  const targets=[...board.people.map(person=>({person})),...board.agents]
  const scroll=dialog.scrollTop, draft=dialog.querySelector('[name=text]')?.value || ''
  const typing=dialog.contains(document.activeElement) && document.activeElement.name==='text'
  show('#'+i.id+'  '+i.title,`
    <p class="quiet">${statusText(i)} · ${points(i)} · ${esc(i.scope.join(', ') || 'Scope unknown')} ${i.confidential?'· Confidential':''}</p>
    ${i.parent?button('← '+item(i.parent).title,'open',i.parent,'link'):''}
    <div class="row">${all(i.issues,issueLink)}${all(i.tags,t=>`<span class="badge">${esc(t)}</span>`)}</div>
    <h2>Pick up here</h2><p>${esc(i.context || i.doneWhen)}</p>
    ${hand?entries(handoff,hand):''}
    ${i.progressHtml || ''}
    ${all(i.links||[],l=>`<a rel="noreferrer" href="${esc(l.url)}">${esc(l.title)}</a> `)}
    ${i.decision?`<p class="warn">Needs ${esc(i.decisionFor)} · ${esc(i.decision)}</p>${i.decisionFor===board.me.person?button('Answer','answer',id):''}`:''}
    ${['Paused','Blocked'].includes(i.stage)?button('Resume','resume',id):''}
    <p><a href="docs/">Project docs ↗</a> · <a href="docs/_board/3">Decisions ↗</a></p>
    <h3>Done when</h3><p>${esc(i.doneWhen || 'Missing · fill in before finishing')}</p>
    ${i.blockedBy.length?`<p class="bad">${esc(waiting(i))}</p>`:''}
    ${all(i.warnings.filter(w=>!list.some(c=>c.id===w.id)),w=>`<p class="warn">Overlap on ${esc(w.paths.join(', '))} with #${w.id} ${esc(w.title)}</p>`)}
    ${i.assignees.length?`<p>Assigned · ${esc(i.assignees.join(', '))}</p>`:''}
    ${i.owner?`<p>${who(i.owner)} · until ${when(i.until)}</p>`:''}
    <div class="row">
    ${eligible?button(i.stage==='Review'?'Take over':'Claim','claim',id):''}
    ${i.mine?button('Update','progress',id)+button('Pause or ask','hold',id)+button('Hand off','handoff',id)+button('Finish','finish',id)+button('Release','release',id):''}
    ${author && !i.owner && i.stage!=='Done'?button('Edit','edit',id):''}
    ${author && !i.parent && !i.owner && i.stage!=='Done'?button('+ Checklist item','part',id):''}
    </div>
    ${eligible && agents.length?`<details><summary>Reserve for my agent</summary>${form('reserve','<select aria-label="Agent thread" name="thread">'+options(agents.map(a=>a.thread))+'</select>','Reserve',id)}</details>`:''}
    ${i.confidential && i.grants?`<details><summary>Access · creator only by default</summary>
    ${all(i.grants,g=>`<div class="spread">${esc(g.thread || g.person)} ${button('Remove','remove',i.grants.indexOf(g))}</div>`)}
    ${form('access','<select aria-label="Access target" name="target">'+all(targets,a=>`<option value="${esc(JSON.stringify({person:a.person,thread:a.thread}))}">${esc(a.person)} · ${esc(a.thread || 'all threads')}</option>`)+'</select>','Grant access',id)}</details>`:''}
    ${i.group?'<section><h2>Checklist</h2>'+all(list,c=>`<button class="line" data-do="open" data-id="${c.id}"><span>#${c.id} ${esc(c.title)} · ${esc(c.owner?.person || c.completedBy?.person || owners(c))}</span>${statusText(c)}</button>`)+'</section>':''}
    ${i.mentionedBy?.length?'<section><h3>Mentioned in</h3>'+all(i.mentionedBy,n=>button('#'+n+' '+item(n).title,'open',n,'line'))+'</section>':''}
    <section><h2>Comments</h2>${form('note',field('text','Use # followed by a task or checklist ID to link it',refresh?draft:'','area'),'Post comment',id)}
    ${activity(history.filter(a=>a.action==='note'))}</section>
    <details><summary>Work history</summary>${activity(history.filter(a=>a.action!=='note'))}</details>`,i.id,'detail')
  if (refresh) {
    if (typing) dialog.querySelector('[name=text]').focus()
    dialog.scrollTop=scroll
  }
}

function editor(i={},parent) {
  const list = key => (i[key] || []).join(', ')
  const text=field('title','High-level title · visible to everyone',i.title)+field('context','Context and starting point',i.context,'area')+
    field('doneWhen','Done when',i.doneWhen,'area')+field('points','Difficulty · 1 to 10',i.id ? i.points : 3,'number','required min="1" max="10"')+
    field('scope','Repos or paths · '+Object.keys(board.repos).join(', '),list('scope') || parent?.scope.join(', '))+
    field('tags','Tags',list('tags'),'text','')+field('assignees','Assign · '+board.people.join(', '),list('assignees'),'text','')+
    field('blockers','Blocked by task numbers',list('blockers'),'text','')+field('issues','GitHub issues · repo#number',list('issues'),'text','')+
    `<label class="row"><input type="checkbox" name="confidential" ${i.confidential?'checked disabled':''}> Confidential</label>`+
    (parent?`<input type="hidden" name="parent" value="${parent.id}">`:'')
  show(i.id?'Edit task':parent?'Add checklist item':'New task','<p class="quiet">Separate lists with commas. Keep titles safe to share.</p>'+form(i.id?'edit_task':'create_task',text,'Save',i.id),i.id || parent?.id)
}

async function action(name,args) {
  const result = await post(name,args)
  if (name==='login') {$('#login').reset();return connect()}
  if (name==='register') main.querySelector('form')?.reset()
  board = await post('board',{})
  render()
  if (result.token) return show('Thread token','<p>Shown once. Store it in your client’s secret manager.</p><code>'+esc(result.token)+'</code>')
  if (result.id) {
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
    args.confidential=el.elements.confidential.checked
  }
  if (name==='hold') for (const k of ['reason','decisionFor','decision']) if (!args[k]) delete args[k]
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
  if (!el) return
  const {do:cmd,id:key}=el.dataset, id=Number(key)
  try {
    if (cmd==='tab') {
      if (key==='Docs') return location.assign('docs/')
      tab=key
      history.replaceState(null,'','#'+tab)
      return render()
    }
    if (cmd==='logout') {
      await fetch('logout',{method:'POST'})
      return showLogin()
    }
    if (cmd==='close') return dialog.close()
    if (cmd==='open') return detail(id)
    if (cmd==='new') return editor()
    if (cmd==='part') return editor({},item(id))
    if (cmd==='edit') return editor(item(id))
    if (cmd==='answer'||cmd==='resume') return show(cmd==='answer'?'Record decision':'Resume work',form(cmd,field('text',cmd==='answer'?'Answer':'What changed?','','area'),'Save',id),id)
    if (cmd==='hold') return show('Pause or ask',form(cmd,'<label>State<select name="state">'+options(['Paused','Blocked','Open'])+'</select></label>'+field('reason','Reason for pause or block','','area','')+field('decisionFor','Decision needed from','','text','')+field('decision','Question · required for Open','','area',''),'Release claim',id),id)
    if (cmd==='import') return show('Preview steps',form('preview','<input type="file" aria-label="Steps JSON" name="file" accept=".json" required>','Preview'))
    if (cmd==='draft') return show('Draft project context',form('draft_docs',all(Object.entries(sections),([k,v])=>field(k,v,'','area')),'Save for private review'))
    if (cmd==='handoff') return show('Hand off for review',form(cmd,all(Object.entries(handoff),([k,v])=>field(k,v,'','area')),'Send to review',id),id)
    if (cmd==='finish') return show('Check completion','<p>'+esc(item(id).doneWhen)+'</p>'+form(cmd,field('tested','How did you verify it?','','area'),'Mark done',id),id)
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
    if (cmd==='claim'||cmd==='release') await action(cmd,{id})
  } catch(e) {toast(e.message)}
})
connect()

function stepsPage() {
  const steps=board.items.filter(i=>i.number)
  main.innerHTML=`<div class="reading"><div class="bar"><h1>Project steps</h1><span class="grow"></span>
    ${button('Import JSON','import')}${button('Export Markdown','markdown')}</div>
    ${steps.some(i=>!i.points || !i.scope.length)?'<p class="quiet">Unrated steps are excluded from point totals. Overlap checks require a known scope.</p>':''}
    ${all([...Map.groupBy(steps,i=>i.phase)],([phase,items])=>`<section><h2>${esc(phase)}</h2>
      ${all(items.sort((a,b)=>a.order-b.order),i=>`<article>
        <div class="spread">${button(i.number+' · '+i.title,'open',i.id,'ref')}${statusText(i)}</div>
        <p>${esc(i.context)}</p><small>${esc([owners(i),i.points?points(i):'',...i.scope].filter(Boolean).join(' · '))}</small>
        ${i.doneWhen?'<p><b>Done when</b> · '+esc(i.doneWhen)+'</p>':'<small> · Missing done criteria</small>'}
        ${i.decision?`<p class="warn">${esc(i.decisionFor)} · ${esc(i.decision)}</p>`:''}
        ${i.blockedBy.length?`<p class="bad">${esc(i.blockedBy.join(' · '))}</p>`:''}
        ${i.progressHtml||''}
      </article>`)}
    </section>`) || '<p>No imported steps yet.</p>'}</div>`
}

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
