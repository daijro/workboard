import { createServer } from 'node:http'
import { DatabaseSync } from 'node:sqlite'
import { readFileSync } from 'node:fs'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { tools, check, Refused, expire, run, view } from './board.js'
import { example, demoAgents } from './demo.js'

async function mcp(req, res, dispatch, payload) {
  const api = new McpServer({ name: 'swarm-board', version: '1.0.0' })
  for (const [name, [description, inputSchema]] of Object.entries(tools)) {
    api.registerTool(name, { description, inputSchema }, args => {
      try {
        return { content: [{ type:'text', text:JSON.stringify(dispatch(name, args)) }] }
      } catch (e) {
        return { isError:true, content:[{ type:'text', text:e instanceof Refused ? e.message : 'Request failed' }] }
      }
    })
  }
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator:undefined, enableJsonResponse:true })
  res.on('close', () => api.close())
  await api.connect(transport)
  await transport.handleRequest(req, res, payload)
}

async function read(req) {
  check(req.headers['content-type']?.split(';')[0] === 'application/json')
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    check(size < 128 * 1024)
    chunks.push(chunk)
  }
  return JSON.parse(Buffer.concat(chunks))
}

const assets = {
  '': ['index.html','text/html'],
  'app.js': ['app.js','text/javascript'],
  'style.css': ['style.css','text/css'],
  'mermaid.js': ['node_modules/mermaid/dist/mermaid.min.js','text/javascript']
}

export function serve() {
  const db = new DatabaseSync(':memory:')
  db.exec('CREATE TABLE projects (path TEXT PRIMARY KEY, state TEXT NOT NULL)')
  db.prepare('INSERT INTO projects VALUES (?,?)').run('/orchard/skyline/', JSON.stringify(example()))
  const load = db.prepare('SELECT state FROM projects WHERE path=?')
  const save = db.prepare('UPDATE projects SET state=? WHERE path=?')
  const streams = new Set()

  // One synchronous transaction covers identity, eligibility and reservation.
  function transact(path, perform) {
    db.exec('BEGIN IMMEDIATE')
    let result, changed
    try {
      const row = load.get(path)
      check(row)
      const p = JSON.parse(row.state)
      expire(p)
      result = perform(p)
      const next = JSON.stringify(p)
      changed = next !== row.state
      if (changed) save.run(next,path)
      db.exec('COMMIT')
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
    if (changed) for (const stream of streams) if (stream.path === path) stream.send()
    return result
  }

  const server = createServer(async (req,res) => {
    res.setHeader('Cache-Control','no-store')
    res.setHeader('X-Content-Type-Options','nosniff')
    res.setHeader('Referrer-Policy','no-referrer')
    res.setHeader('Content-Security-Policy',"default-src 'self'; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'")
    try {
      const port = server.address().port
      check(['127.0.0.1','localhost'].some(h => req.headers.host === h + ':' + port))
      check(!req.headers.origin || req.headers.origin === 'http://' + req.headers.host)
      if (req.url === '/') return res.writeHead(302,{Location:'/orchard/skyline/'}).end()
      const [,path,route] = req.url.match(/^(\/[a-z0-9-]+\/[a-z0-9-]+\/)([a-z.]*)$/) || []
      check(path)
      if (Object.hasOwn(assets,route)) {
        const [file,mime] = assets[route]
        return res.writeHead(200,{'Content-Type':mime+'; charset=utf-8'}).end(readFileSync(file))
      }
      const isMcp = route === 'mcp'
      const me = isMcp ? demoAgents.find(a => req.headers.authorization === 'Bearer '+a.thread)
        : {person:'Mira',agent:'Web',thread:'web:Mira'}
      if (!me) return res.writeHead(401).end()
      const dispatch = (name,args) => transact(path,p => run(p,me,name,args))
      if (req.method === 'GET' && route === 'events') {
        const snapshot = () => JSON.stringify(dispatch('board',{}))
        let last = snapshot()
        res.writeHead(200,{'Content-Type':'text/event-stream','X-Accel-Buffering':'no'})
        res.write('data: '+last+'\n\n')
        const stream = {path, send() {
          const next = snapshot()
          if (next !== last) res.write('data: '+next+'\n\n')
          last = next
        }}
        streams.add(stream)
        res.on('close', () => streams.delete(stream))
        return
      }
      if (req.method !== 'POST') return res.writeHead(405).end()
      const payload = await read(req)
      if (isMcp) return await mcp(req,res,dispatch,payload)
      check(route === 'action')
      const result = dispatch(payload.name,payload.args)
      res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify(result))
    } catch (e) {
      if (res.headersSent) return res.end()
      res.writeHead(400).end(e instanceof Refused ? e.message : 'Invalid request')
    }
  })
  const sweep = setInterval(() => {
    for (const {path} of db.prepare('SELECT path FROM projects').all()) transact(path, () => {})
  },15000)
  server.on('close', () => {clearInterval(sweep); db.close()})
  return server
}

if (import.meta.main) {
  check(process.argv.includes('--demo'), 'Use npm run demo')
  serve().listen(4827,'127.0.0.1', () => console.log('Demo at http://127.0.0.1:4827'))
}
