import { importSteps, exportSteps } from './steps.js'
import { handbook } from './docs/render.mjs'
import { createHash, randomBytes } from 'node:crypto'
import { z } from 'zod'
import { disconnect, same, share, unshare } from './share.js'
import { attach, detach } from './mail.js'
import { access, check, markAgent, move, record, remove, run, view, expire, web } from './board.js'
export { web }

const label = z.string().trim().regex(/^[a-zA-Z0-9][a-zA-Z0-9._ -]{0,63}$/)
const digest = value => createHash('sha256').update(value).digest('hex')

export function join(p,name,subject) {
  const person = label.parse(name)
  const known = p.people.find(n => n.toLowerCase() === person.toLowerCase())
  if (known) {
    check(!subject || p.members.some(m => m.person === known && m.subject === subject))
    return known
  }
  check(!subject || !p.members.some(m => m.subject === subject),'Use your existing name')
  p.people.push(person)
  if (subject) p.members.push({person,subject})
  record(p,web(person),'joined')
  return person
}

export function identify(p,auth,demo) {
  if (!auth?.startsWith('Bearer ')) return
  const value = auth.slice(7)
  const found = p.agents.find(a => !a.revoked && (a.digest ? a.digest === digest(value) : demo && value === a.thread))
  if (found) return {person:found.person,agent:found.agent,thread:found.thread}
}

// The token of another board. It can only exchange shared tasks.
export const linkFor = (p,auth) => auth?.startsWith('Bearer ') ? p.links?.find(l => l.digest === digest(auth.slice(7))) : undefined

// The name is stored wherever a person appears, so a rename rewrites the whole project state.
export function rename(p,me,name) {
  const parsed = label.safeParse(name)
  check(parsed.success,'Use letters, numbers, spaces, dots or dashes')
  const person = parsed.data
  check(!p.people.some(n => n !== me.person && n.toLowerCase() === person.toLowerCase()),'That name is taken')
  const swap = n => n === me.person ? person : n
  Object.assign(p,JSON.parse(JSON.stringify(p),(key,value) =>
    ['person','heldBy','decisionFor','to'].includes(key) ? swap(value) :
    ['people','assignees'].includes(key) && Array.isArray(value) ? value.map(swap) :
    key === 'thread' && value === 'web:'+me.person ? 'web:'+person : value))
  if (person !== me.person) record(p,web(person),'renamed',null,{text:me.person+' is now '+person})
  return {person}
}

export function human(p,me,name,args,mail) {
  if (name === 'move') return move(p,me,args)
  if (name === 'remove') return remove(p,me,args.id)
  if (name === 'rename') return rename(p,me,args.name)
  if (name === 'steps') return importSteps(p,me,args)
  if (name === 'markdown') return exportSteps(p,me)
  if (name === 'access') return access(p,me,args)
  if (name === 'clearance') return markAgent(p,me,args)
  if (name === 'attach') return attach(p,me,args,mail)
  if (name === 'detach') return detach(p,me,args)
  if (name === 'share') return share(p,me,args)
  if (name === 'unshare') return unshare(p,me,args)
  if (name === 'same') return same(p,me,args)
  if (name === 'disconnect') return disconnect(p,me,args)
  if (name === 'connect') {
    const parsed = label.safeParse(args.board)
    check(parsed.success,'Use letters, numbers, spaces, dots or dashes')
    p.links ??= []
    check(!p.links.some(l => l.name.toLowerCase() === parsed.data.toLowerCase()),'Already connected. Disconnect it first')
    const token = randomBytes(32).toString('base64url')
    p.links.push({name:parsed.data,person:me.person,digest:digest(token)})
    record(p,me,'connected '+parsed.data)
    return {token}
  }
  // Lets agents without the VPN through Cloudflare, to the address for agents only. The same for everyone, so all people here can read it in the guide.
  if (name === 'agent_access') {
    const parsed = z.strictObject({id:z.string().trim().regex(/^[\w.-]{8,100}$/),secret:z.string().trim().regex(/^[\w-]{20,200}$/),until:z.iso.date()}).safeParse(args)
    check(parsed.success,'Copy both values exactly as Cloudflare shows them')
    p.agentAccess = parsed.data
    record(p,me,'changed the Cloudflare service token')
    return {}
  }
  if (name === 'register') {
    const parsed = z.strictObject({agent:label,thread:label.optional(),confidential:z.boolean()}).safeParse(args)
    check(typeof args.confidential === 'boolean','Say whether this agent may see confidential work')
    check(parsed.success,'Use letters, numbers, spaces, dots or dashes')
    const {agent,confidential} = parsed.data, taken = name => p.agents.some(a => a.thread === name)
    // Every token is its own worker, even when two share a name.
    let thread = parsed.data.thread, n = 1
    if (!thread) do thread = agent.toLowerCase().replaceAll(' ','-').slice(0,56)+'-'+n++; while (taken(thread))
    check(!taken(thread),'Thread name already used')
    const token = randomBytes(32).toString('base64url')
    p.agents.push({person:me.person,agent,thread,confidential,digest:digest(token),seen:p.activity.length})
    record(p,me,'registered thread',null,{agent,thread})
    return {token}
  }
  if (name === 'revoke' || name === 'reserve') {
    const agent = p.agents.find(a => !a.revoked && a.person === me.person && a.thread === args.thread)
    check(agent)
    if (name === 'reserve') {
      check(view(p,me).items.some(i => i.id === args.id))
      const actor = {person:agent.person,agent:agent.agent,thread:agent.thread}
      const result = run(p,actor,'claim',{id:args.id})
      record(p,me,'reserved for thread',{id:args.id},{thread:agent.thread})
      return {id:result.id,stage:result.stage}
    }
    agent.revoked = true
    delete agent.digest
    for (const item of p.items) if (item.owner?.thread === agent.thread) item.until = 0
    expire(p)
    record(p,me,'revoked thread',null,{thread:agent.thread})
    return {}
  }
  if (name === 'publish' || name === 'discard') {
    const draft = p.drafts.find(d => d.ref === args.ref && d.author.person === me.person)
    check(draft)
    if (name === 'publish') {
      try { handbook({...p,docs:[...p.docs,draft]}) }
      catch { check(false,'Remove private material or invalid Markdown links before publishing') }
      p.docs.push(draft)
    }
    p.drafts.splice(p.drafts.indexOf(draft),1)
    record(p,me,name+' docs',null,{ref:draft.ref})
    return {}
  }
  return run(p,me,name,args)
}
