import test from 'node:test'
import assert from 'node:assert/strict'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { serve } from './server.js'

const handoff = {id:1,done:'Map',left:'Distances',tested:'Route example',risks:'Rounding',branchOrPR:'map',next:'Verify miles'}
test('Two people race through MCP while the site watches', async t => {
  const server = serve().listen(0,'127.0.0.1')
  await new Promise(resolve => server.once('listening',resolve))
  t.after(() => {server.close(); server.closeAllConnections()})
  const url = 'http://127.0.0.1:'+server.address().port+'/orchard/skyline/'
  const events = await fetch(url+'events')
  const stream = events.body.pipeThrough(new TextDecoderStream()).getReader()
  t.after(() => stream.cancel())
  let buffer = ''
  async function frame() {
    while (!buffer.includes('\n\n')) buffer += (await stream.read()).value
    const end = buffer.indexOf('\n\n')
    const board = JSON.parse(buffer.slice(6,end))
    buffer = buffer.slice(end+2)
    return board
  }
  assert.equal((await frame()).items[0].stage,'Open')
  const calls = []
  for (const thread of ['scout-17','atlas-42']) {
    const client = new Client({ name:thread,version:'1' })
    await client.connect(new StreamableHTTPClientTransport(new URL(url+'mcp'), {
      requestInit:{headers:{Authorization:'Bearer '+thread}}
    }))
    t.after(() => client.close())
    calls.push(async (name,args={}) => {
      const result = await client.callTool({name, arguments:args})
      if (result.isError) throw Error(result.content[0].text)
      return JSON.parse(result.content[0].text)
    })
  }
  const race = await Promise.allSettled(calls.map(call => call('claim',{id:1})))
  assert.equal(race.filter(r => r.status === 'fulfilled').length,1)
  const loser = race.findIndex(r => r.status === 'rejected')
  assert.match(race[loser].reason.message,/Already claimed/)
  const [a,b] = [calls[1-loser],calls[loser]]
  const live = await frame()
  assert.equal(live.items[0].owner.person,['Mira','Leon'][1-loser])
  assert.deepEqual(live.items[1].warnings[0].paths,['C'])
  assert.deepEqual((await b('claim',{id:2})).warnings[0].paths,['C'])
  await a('handoff',handoff)
  const review = await b('board')
  assert.equal(review.items[0].stage,'Review')
  for (const key in handoff) assert.equal(review.activity.at(-1)[key],handoff[key])
  assert.equal((await b('claim',{id:1})).stage,'In progress')
})

import { run, view, access, expire } from './board.js'
import { example, demoAgents } from './demo.js'

const [scout,atlas] = demoAgents
const mira = {person:'Mira',agent:'Web',thread:'web:Mira'}
const other = {...atlas,thread:'another'}
const work = {title:'Public topic',doneWhen:'Internal zebra criteria',points:7,scope:['C/zebra'],tags:['zebra']}
test('Title only through reads, derived data, mutations, grants and revocation', () => {
  const p = example()
  p.agents = demoAgents
  const {id} = run(p,scout,'create_task',{...work,confidential:true,assignees:['Mira']})
  const before = view(p,atlas)
  assert.deepEqual(before.restricted,['Public topic'])
  assert.doesNotMatch(JSON.stringify(before),/zebra/)
  run(p,scout,'claim',{id})
  run(p,scout,'progress',{id,text:'zebra update'})
  run(p,scout,'note',{id,text:'zebra message'})
  assert.deepEqual(view(p,atlas),before)
  assert.doesNotMatch(JSON.stringify(run(p,atlas,'suggest',{})),/zebra/)
  assert.deepEqual(run(p,atlas,'claim',{id:3}).warnings,[])
  for (const [name,args] of Object.entries({claim:{},edit_task:{title:'Oops'},note:{text:'test'},
    finish:{tested:'yes'},release:{},progress:{},handoff})) {
    assert.throws(() => run(p,atlas,name,{...args,id}),/Unavailable/)
  }
  assert.throws(() => run(p,atlas,'create_task',{...work,blockers:[id]}),/Unavailable/)
  assert.throws(() => access(p,{...atlas,thread:'web:Leon'},{id,person:'Leon',allow:true}))
  run(p,scout,'handoff',{...handoff,id,next:'zebra handoff'})
  access(p,mira,{id,person:'Leon',thread:atlas.thread,allow:true})
  assert.match(JSON.stringify(view(p,atlas)),/zebra handoff/)
  assert.doesNotMatch(JSON.stringify(view(p,other)),/zebra/)
  run(p,atlas,'claim',{id})
  access(p,mira,{id,person:'Leon',thread:atlas.thread,allow:false})
  assert.doesNotMatch(JSON.stringify(view(p,atlas)),/zebra/)
  assert.equal(view(p,mira).items.at(-1).stage,'Open')
  access(p,mira,{id,person:'Leon',allow:true})
  assert.equal(view(p,other).activity.at(-1).action,'granted access')
})
test('Parent privacy and partial checklists do not disclose hidden changes', () => {
  const p = example()
  const {id} = run(p,scout,'create_task',{...work,parent:1,confidential:true})
  const before = view(p,atlas)
  run(p,scout,'claim',{id})
  run(p,scout,'finish',{id,tested:'zebra'})
  assert.deepEqual(view(p,atlas),before)
  assert.equal(view(p,scout).items[0].stage,'Done')
  const parent = run(p,scout,'create_task',{...work,confidential:true}).id
  run(p,scout,'create_task',{...work,title:'zebra',parent})
  assert.doesNotMatch(JSON.stringify(view(p,atlas)),/zebra/)
})
test('Checklists split work, inherit named blockers, preserve progress after silence', () => {
  const p = example()
  run(p,scout,'edit_task',{id:1,assignees:['Mira','Leon'],blockers:[3]})
  const {id} = run(p,scout,'create_task',{...work,parent:1,assignees:['Leon']})
  const second = run(p,scout,'create_task',{...work,parent:1}).id
  assert.throws(() => run(p,atlas,'claim',{id}),/Validate station codes/)
  run(p,scout,'claim',{id:3})
  assert.match(run(p,scout,'finish',{id:3,tested:'ok'}).reminder,/Docs/)
  assert.throws(() => run(p,scout,'claim',{id}),/Assigned/)
  run(p,atlas,'claim',{id})
  run(p,scout,'claim',{id:second})
  assert.throws(() => run(p,other,'progress',{id}),/Claim first/)
  run(p,atlas,'progress',{id,text:'saved'})
  assert.deepEqual(view(p,atlas).workload.map(w => w.active),[7,7,0])
  p.items[id-1].until = 0
  expire(p)
  assert.equal(view(p,atlas).notices.at(-1).action,'claim expired')
  assert.equal(view(p,atlas).activity.at(-2).text,'saved')
  run(p,other,'claim',{id})
})
