import { z } from 'zod'
import { check, record, validate, view, Refused } from './board.js'
import { lane, waiting } from './graph.js'

const label = z.string().trim().min(1).max(120).regex(/^[^\r\n]+$/)
const number = z.union([z.int().positive(),label]).transform(String)
const text = z.string().trim().max(8000)
const states = new Map([['idle','Open'],['in progress','In progress'],['blocked','Blocked'],['paused','Paused'],['done','Done']])
const schema = z.strictObject({
  number, parent:number.optional(), phase:label, order:z.int(), title:label, purpose:z.string().trim().min(1).max(500).regex(/^[^\r\n]+$/),
  owners:z.array(label), progress:text, dependsOn:z.array(number),
  state:z.enum([...states.keys()]), reason:text.optional(), decisionFor:text.optional(), decision:text.optional(),
  scope:z.array(label).max(40).optional(), points:z.int().min(1).max(10).optional(),
  doneWhen:text.optional(), updatedAt:label.optional(), confidential:z.boolean().optional(),
  links:z.array(z.strictObject({title:label,url:z.url({protocol:/^https?$/})})).optional()
})

export function importSteps(p,me,args) {
  check(Array.isArray(args.steps) && args.steps.length && Object.keys(args).every(k=>['steps','apply'].includes(k)), 'Expected a steps array')
  const next = structuredClone(p)
  const report = {created:[],changed:[],unchanged:[],conflicts:[]}
  const numbers = new Map(next.items.filter(i=>i.number).map(i=>[i.number,i]))
  const batch = new Map()
  const seen = new Set()
  next.imports ??= {}
  for (const [index,row] of args.steps.entries()) {
    const parsed = schema.safeParse(row)
    const name = 'Step '+(number.safeParse(row?.number).data || 'at row '+(index+1))
    if (!parsed.success) {
      const error = parsed.error.issues[0]
      throw new Refused(name+' · invalid '+(error.keys || error.path).join('.'))
    }
    const step = parsed.data
    check(!seen.has(step.number),name+' · duplicate number')
    seen.add(step.number)
    check(Boolean(step.decision) === Boolean(step.decisionFor),name+' · supply both decision and decisionFor')
    check(!['paused','blocked'].includes(step.state) || step.reason,name+' · missing reason')
    let item = numbers.get(step.number)
    if (item?.removed) {
      report.unchanged.push(step.number)
      continue
    }
    if (!item) {
      item = {id:next.items.length+1,author:me,tags:[],issues:[],assignees:[me.person],grants:[]}
      next.items.push(item)
      numbers.set(step.number,item)
      report.created.push(step.number)
    } else {
      const prior = next.imports[item.id]
      if (item.author.person !== me.person) {
        report.conflicts.push(step.number)
        continue
      }
      if (prior.source === JSON.stringify(step)) {
        report.unchanged.push(step.number)
        continue
      }
      if ((item.confidential && !step.confidential) || (item.owner && item.owner.thread !== me.thread) || next.items.some(i=>i.parent===item.id)
          || p.activity.slice(prior.after).some(a=>a.id===item.id)) {
        report.conflicts.push(step.number)
        continue
      }
      report.changed.push(step.number)
    }
    batch.set(step.number,step)
    // Owner labels describe how someone runs their own agents, so they stay in the source file.
    const {state,dependsOn,purpose,parent,owners, ...fields} = step
    delete item.owner
    if (state==='in progress') item.owner=me
    Object.assign(item,{points:null,scope:[],doneWhen:'',reason:'',decision:'',decisionFor:'',links:[],
      updatedAt:null,confidential:false,...fields,context:purpose,stage:states.get(state)})
  }
  const nested = new Set(args.steps.map(s=>String(s.parent)))
  for (const step of batch.values()) {
    const item = numbers.get(step.number)
    if (step.parent) {
      const parent = numbers.get(step.parent)
      if (parent && !next.items[parent.parent-1]?.number) delete parent.parent
      check(parent && parent.id !== item.id && !batch.get(step.parent)?.parent && !parent.parent &&
        parent.author.person===me.person && !parent.owner && parent.stage!=='Done','Step '+step.number+' · invalid parent')
      item.parent=parent.id
    } else if (nested.has(step.number) || next.items.some(i=>i.parent===item.id)) delete item.parent
    else {
      let group = next.items.find(i=>!i.number && i.phase===step.phase)
      if (!group) {
        group = {id:next.items.length+1,author:me,title:step.phase,phase:step.phase,stage:'Open',context:'',doneWhen:'',
          points:null,scope:[],tags:[],issues:[],assignees:[],blockers:[],grants:[],confidential:false}
        next.items.push(group)
      }
      item.parent=group.id
    }
    item.blockers = step.dependsOn.map(n=>{
      check(numbers.has(n),'Step '+step.number+' · missing dependency '+n)
      return numbers.get(n)
    }).filter(i=>!i.removed).map(i=>i.id)
    record(next,me,'import step',item,{text:item.progress})
    next.imports[item.id]={source:JSON.stringify(step),after:next.activity.length}
  }
  for (const n of batch.keys()) {
    try { validate(next,numbers.get(n),me) }
    catch(e) { throw new Refused('Step '+n+' · '+e.message) }
  }
  if (args.apply === true && !report.conflicts.length) Object.assign(p,next)
  return report
}

export function exportSteps(p,me) {
  const steps = view(p,me).items.filter(i=>i.number)
  const cell = s => String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('|','\\|').replace(/\r?\n/g,'<br>')
  const lines=[]
  for (const [phase,items] of Map.groupBy(steps,i=>i.phase)) {
    lines.push('## '+cell(phase),'','| Number | Title | State | Claimed by | Progress |','|---|---|---|---|---|')
    for (const i of items.sort((a,b)=>a.order-b.order)) {
      const state = [lane(i),waiting(i.blockedBy),i.decision].filter(Boolean).join(' · ')
      lines.push('| '+[i.number,i.title,state,i.owner?.person || i.assignees.join(', '),i.progress].map(cell).join(' | ')+' |')
    }
    lines.push('')
  }
  return {markdown:lines.join('\n')}
}
