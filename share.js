// Shares single tasks with another board. Neither server can reach the other, so link.mjs carries messages between them.
// Each board keeps its own copy, with its own number, place, people and links. What crosses is in `text`, `statusOf` and new comments, nothing else.
// People of the other board are called “Mira · Orchard” here. No name on this board can look like that, so they never get anyone's rights.
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { check, canRead, children, clear, get, moved, record, stage, web } from './board.js'

const fields = ['title','context','doneWhen','points']
const words = z.string().max(20000), name = z.string().trim().min(1).max(80), time = z.number().nonnegative()
const someone = z.object({person:name,agent:name}).nullable()
const message = z.object({
  items:z.array(z.object({
    key:z.uuid(),parent:z.uuid().optional(),
    text:z.object({title:z.string().trim().min(1).max(200).regex(/^[^\r\n]+$/),context:words,doneWhen:words,points:z.int().min(1).max(10).nullable()}),
    textAt:z.object({title:time,context:time,doneWhen:time,points:time}),
    status:z.object({stage:z.enum(['Open','In progress','Review','Done','Paused','Blocked']),holder:someone,by:someone,reason:words,progress:words}).nullable(),
    kept:z.array(name).max(40),statusAt:time,heldAt:time.optional()
  })).max(1000).default([]),
  notes:z.array(z.object({n:z.int().positive(),key:z.uuid(),at:time,by:someone,text:words})).max(200).default([]),
  gone:z.array(z.uuid()).max(5000).default([]),
  // The board's own icon. It is sent only to a board that does not hold it yet.
  logo:z.object({hash:z.string().max(64),data:z.string().max(100000).regex(/^data:image\/(svg\+xml|png|webp|x-icon);base64,[A-Za-z0-9+/]+={0,2}$/).optional()}).optional(),
  holds:z.string().max(64).optional(),
  url:z.url({protocol:/^https$/}).max(300).optional(),
  // Items of theirs that a shared text mentions.
  named:z.array(z.object({n:z.int().positive(),title:z.string().max(200).optional(),stage:z.string().max(40).optional()})).max(5000).optional(),
  got:z.int().nonnegative().optional()
})

const equal = (a,b) => JSON.stringify(a) === JSON.stringify(b)
const visitor = (who,link) => ({person:who.person+' · '+link,agent:who.agent,thread:link+'/'+who.agent})
const courier = link => ({person:'Board · '+link,agent:'Board',thread:link+'/'})
const theirs = i => Boolean(i.owner?.thread.startsWith(i.shared.with+'/'))
const linkTo = (p,name) => p.links?.find(l => l.name === name)
const sharedWith = (p,name) => p.items.filter(i => !i.removed && i.shared?.with === name)

const literal = text => text.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')

// Numbers mean something else on the other board. A shared item is named by its key. Any other one arrives as “Orchard#12”, and its title and status are told along.
function outgoing(p,text,link) {
  const point = i => {
    if (i.shared?.with === link.name && !i.removed) return '#'+i.shared.key
    if (!(link.told ??= []).includes(i.id)) link.told.push(i.id)
    return `{{mine:${i.id}}}`
  }
  // Emails stay on their own board.
  return text.replace(/\bmail#\d+\b/g,'an email').replace(new RegExp('(?<!\\w)'+literal(link.name)+'#(\\d+)\\b','g'),'{{yours:$1}}').replace(/(?:([\w./-]+) )?(?<![\w&/])#(\d+)\b/g,(raw,before,n) => {
    const item = get(p,Number(n)), other = before && (/[-./]/.test(before) || Object.keys(p.repos).some(repo => repo.toLowerCase() === before.toLowerCase()))
    return item && !other ? (before ? before+' ' : '')+point(item) : raw
  }).replace(/\bstep (\d+)\b/gi,(raw,n) => {
    const item = p.items.find(i => i.number === n)
    return item ? point(item) : raw
  })
}
const incoming = (p,text,link) => text.replace(/#([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\b/g,(raw,key) => {
  const item = sharedWith(p,link).find(i => i.shared.key === key)
  return item ? '#'+item.id : 'another item'
}).replace(/\{\{(mine|yours):(\d+)\}\}/g,(raw,whose,n) => (whose === 'mine' ? link : '')+'#'+n)
// Someone who is on neither side: sees nothing confidential.
const outsider = {person:'',agent:'',thread:''}

const textOf = i => Object.fromEntries(fields.map(f => [f,i[f] || (f === 'points' ? null : '')]))
const waits = ['Paused','Blocked']
// Undefined while someone over there holds it: then only they can change it.
function statusOf(p,i) {
  if (children(p,i).length || theirs(i)) return
  const suffix = ' · '+i.shared.with, plain = who => who ? {person:who.person.endsWith(suffix) ? who.person.slice(0,-suffix.length) : who.person,agent:who.agent} : null
  const stage = i.decision && i.stage === 'Open' ? 'Blocked' : i.stage
  return {stage,holder:plain(i.owner),by:stage === 'Done' ? plain(i.completedBy) : null,
    reason:i.decision ? 'Needs a decision from '+i.decisionFor : waits.includes(stage) ? i.reason || '' : '',
    // What was reported before it was shared stays here.
    progress:i.progress && i.progress !== i.shared.old ? i.progress : ''}
}

// Finds what changed here since the last message.
function refresh(p,i,now) {
  const s = i.shared, text = textOf(i), status = statusOf(p,i)
  for (const f of fields) if (text[f] !== s.text[f]) s.textAt[f] = now
  s.text = text
  if (!status || equal(status,s.status)) return
  if (status.holder && !s.status?.holder) s.heldAt = now
  if (!status.holder) delete s.heldAt
  s.status = status
  s.statusAt = now
}

function start(p,i,link,now) {
  i.shared = {key:randomUUID(),with:link,from:p.activity.length,old:i.progress || '',textAt:Object.fromEntries(fields.map(f => [f,now])),statusAt:now}
  i.shared.text = textOf(i)
  i.shared.status = statusOf(p,i)
  if (i.shared.status?.holder) i.shared.heldAt = now
  delete i.unshared
}

function stop(p,i,tell) {
  if (tell) (p.gone ??= []).push({key:i.shared.key,with:i.shared.with})
  if (theirs(i)) clear(i,'Open')
  delete i.shared
  // Its card may still be shared, and would take it along again.
  if (i.parent) i.unshared = true
}

export function share(p,me,args) {
  const {id,link} = z.strictObject({id:z.int().positive(),link:name}).parse(args), item = get(p,id), now = Date.now()
  check(canRead(p,item,me) && linkTo(p,link))
  check(!item.confidential && !get(p,item.parent)?.confidential,'Confidential work cannot be shared')
  check(!item.shared,'Already shared with '+item.shared?.with)
  for (const i of [item,...children(p,item)]) if (!i.confidential && !i.shared) start(p,i,link,now)
  record(p,me,'shared with '+link,item)
  return {id}
}

export function unshare(p,me,args) {
  const {id} = z.strictObject({id:z.int().positive()}).parse(args), item = get(p,id)
  check(canRead(p,item,me) && item.shared)
  record(p,me,'stopped sharing with '+item.shared.with,item)
  for (const i of [item,...children(p,item)]) if (i.shared) stop(p,i,true)
  return {id}
}

// The task that arrived is one we already have. Ours goes on, with the shared words. What it said before stays in its history.
export function same(p,me,args) {
  const {id,into} = z.strictObject({id:z.int().positive(),into:z.int().positive()}).parse(args), from = get(p,id), item = get(p,into)
  check(from !== item && canRead(p,from,me) && canRead(p,item,me) && from.shared)
  check(!item.shared,'That one is shared already')
  check(!item.confidential && !get(p,item.parent)?.confidential,'Confidential work cannot be shared')
  check(!(from.owner && item.owner),'Both are claimed. Finish or release one of them first')
  const steps = children(p,from), own = children(p,item)
  check(!steps.length || !item.parent,'A task with steps can only join a main task')
  record(p,me,'joined with a shared task',item,{text:[item.title,item.context,item.doneWhen].filter(Boolean).join('\n\n')})
  item.shared = {...from.shared,old:item.progress || '',from:p.activity.length}
  for (const f of fields) if (from[f]) item[f] = from[f]
  if (!own.length && !steps.length && !item.owner && (from.owner || item.stage === 'Open')) {
    clear(item,from.stage)
    for (const key of ['owner','reason','heldBy','completedBy']) if (from[key]) item[key] = from[key]
    if (from.progress) item.progress = from.progress
  }
  for (const step of steps) {
    // A step both already had goes on as one too, unless both are being worked on.
    const twin = own.find(o => !o.shared && !o.confidential && !(o.owner && step.owner) && o.title.toLowerCase() === step.title.toLowerCase())
    if (twin) same(p,me,{id:step.id,into:twin.id})
    else step.parent = item.id
  }
  for (const i of own) if (!i.confidential && !i.shared) start(p,i,item.shared.with,Date.now())
  for (const a of p.activity) if (a.id === from.id) a.id = item.id
  for (const i of p.items) i.blockers = [...new Set(i.blockers.map(b => b === from.id ? item.id : b))].filter(b => b !== i.id)
  clear(from,'Open')
  delete from.shared
  from.removed = true
  return {id:item.id}
}

export function disconnect(p,me,args) {
  const {link} = z.strictObject({link:name}).parse(args), at = p.links?.findIndex(l => l.name === link && l.person === me.person)
  check(at >= 0)
  for (const i of sharedWith(p,link)) stop(p,i)
  p.gone = (p.gone || []).filter(g => g.with !== link)
  p.links.splice(at,1)
  record(p,me,'disconnected '+link)
  return {}
}

function place(p,link,r) {
  const parent = r.parent && sharedWith(p,link.name).find(i => i.shared.key === r.parent && !i.parent)
  const item = {...r.text,title:incoming(p,r.text.title,link.name).slice(0,120),scope:[],tags:[],assignees:[],blockers:[],issues:[],confidential:false,grants:[],
    id:p.items.length+1,stage:'Open',author:web(link.person),...(parent && {parent:parent.id})}
  item.shared = {key:r.key,with:link.name,from:p.activity.length,old:'',textAt:Object.fromEntries(fields.map(f => [f,0])),statusAt:0,text:{}}
  p.items.push(item)
  record(p,courier(link.name),'arrived',item)
  return item
}

function takeStatus(p,i,r,link) {
  if (!r.status || children(p,i).length) return
  const s = i.shared, {holder,by,stage} = r.status, ours = i.owner && !theirs(i)
  if (holder && ours) {
    // Both claimed it before they heard of each other. The first claim stays, and both boards come to the same result.
    const order = (r.heldAt ?? r.statusAt) - (s.heldAt ?? s.statusAt), sign = who => who.person+'\n'+who.agent
    if (order > 0 || (order === 0 && sign(holder) >= sign(i.owner))) return
  } else if (r.statusAt <= s.statusAt) return
  const who = holder || by ? visitor(holder || by,link.name) : courier(link.name)
  const reason = waits.includes(stage) ? incoming(p,r.status.reason,link.name) || 'No reason given' : '', progress = incoming(p,r.status.progress,link.name)
  // A person and their agent often take turns holding it. That moves nothing, so nobody hears of it. Losing a claim to the other board does count.
  const moves = i.stage !== stage || (holder && ours), taken = holder && i.owner?.person !== who.person
  clear(i,stage)
  for (const key of ['completedBy','reason','heldBy']) delete i[key]
  if (holder) i.owner = who
  if (stage === 'Done') i.completedBy = who
  if (reason) Object.assign(i,{reason,heldBy:who.person})
  if (moves) record(p,who,'moved to '+stage,i,reason && {text:reason})
  else if (taken) record(p,who,'claim',i)
  if (progress && progress !== i.progress) {
    i.progress = progress
    record(p,who,'progress',i,{text:progress})
  }
  if (i.parent) moved(p,i)
  // This is what they have. If it differs from what we have, the next message tells them.
  Object.assign(s,{status:{stage,holder,by,reason,progress},statusAt:Math.min(r.statusAt,Date.now()),heldAt:r.heldAt})
}

// Comments cross, and so does what a handoff or a finish says.
const labels = {done:'Done',left:'Left',tested:'Tested',risks:'Risks',branchOrPR:'Branch or pull request',next:'Next'}
const said = a => a.action === 'note' ? a.text : ['handoff','finish'].includes(a.action) && a.tested ?
  (a.action === 'finish' ? 'Finished.' : 'Handed over.')+Object.entries(labels).filter(([key]) => a[key]).map(([key,label]) => '\n'+label+': '+a[key]).join('') : undefined

// Takes in what the other board sent, and answers with everything we share with it.
export function exchange(p,link,input,own = {}) {
  const parsed = message.safeParse(input ?? {}), now = Date.now()
  check(parsed.success,'Not a message from a board')
  const {items,notes,gone,got,holds} = parsed.data, mine = () => sharedWith(p,link.name), find = key => mine().find(i => i.shared.key === key)
  if (parsed.data.logo?.data) link.logo = parsed.data.logo
  if (parsed.data.url) link.url = parsed.data.url
  if (parsed.data.named) link.items = Object.fromEntries(parsed.data.named.map(({n,title,stage}) => [n,{title,stage}]))
  for (const card of mine()) for (const i of children(p,card)) if (!i.shared && !i.confidential && !i.unshared) start(p,i,link.name,now)
  for (const i of mine()) refresh(p,i,now)
  for (const key of gone) {
    const i = find(key)
    if (!i) continue
    record(p,courier(link.name),'no longer shared',i)
    stop(p,i)
  }
  const left = new Set((p.gone || []).filter(g => g.with === link.name).map(g => g.key))
  const here = items.filter(r => !left.has(r.key)).sort((a,b) => Boolean(a.parent) - Boolean(b.parent))
  const fresh = new Set(here.filter(r => !find(r.key)).map(r => place(p,link,r)))
  for (const r of here) {
    const i = find(r.key), s = i.shared, changed = []
    for (const f of fields) {
      if (r.textAt[f] <= s.textAt[f]) continue
      const value = typeof r.text[f] === 'string' ? incoming(p,r.text[f],link.name) : r.text[f]
      if (value !== textOf(i)[f]) changed.push(f)
      i[f] = value
      s.textAt[f] = Math.min(r.textAt[f],now)
    }
    s.text = textOf(i)
    if (changed.length && !fresh.has(i)) record(p,courier(link.name),'edit_task',i,{changed})
    s.keepers = r.kept
    takeStatus(p,i,r,link)
  }
  for (const n of notes) {
    const i = n.n > (link.got || 0) && find(n.key)
    if (i) p.activity.push({at:Math.min(n.at,now),actor:n.by ? visitor(n.by,link.name) : courier(link.name),action:'note',id:i.id,text:incoming(p,n.text,link.name),from:link.name})
    link.got = Math.max(link.got || 0,n.n)
  }
  const send = mine()
  const answer = {
    items:send.map(i => ({key:i.shared.key,...(get(p,i.parent)?.shared?.with === link.name && {parent:get(p,i.parent).shared.key}),
      text:Object.fromEntries(fields.map(f => [f,typeof i.shared.text[f] === 'string' ? outgoing(p,i.shared.text[f],link) : i.shared.text[f]])),textAt:i.shared.textAt,
      status:(s => s ? {...s,reason:outgoing(p,s.reason,link),progress:outgoing(p,s.progress,link)} : null)(statusOf(p,i)),
      kept:i.owner || i.stage === 'Done' ? [] : i.assignees,statusAt:i.shared.statusAt,heldAt:i.shared.heldAt})),
    notes:got === undefined ? [] : p.activity.map((a,n) => ({a,n:n+1})).filter(({a,n}) => n > got && said(a) && !a.from && send.some(i => i.id === a.id && n > i.shared.from))
      .slice(0,200).map(({a,n}) => ({n,key:get(p,a.id).shared.key,at:a.at,by:{person:a.actor.person,agent:a.actor.agent},text:outgoing(p,said(a),link)})),
    gone:[...left],got:link.got || 0,holds:link.logo?.hash,url:own.url,
    ...(own.logo && {logo:{hash:own.logo.hash,...(got !== undefined && holds !== own.logo.hash && {data:own.logo.data})}})
  }
  answer.named = (link.told || []).map(n => ({n,...(canRead(p,get(p,n),outsider) && {title:get(p,n).title,stage:stage(p,get(p,n),outsider)})}))
  return answer
}
