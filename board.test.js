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
