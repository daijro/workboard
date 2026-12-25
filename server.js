import { createServer } from 'node:http'
import { DatabaseSync } from 'node:sqlite'
import { readFileSync } from 'node:fs'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { createRemoteJWKSet, jwtVerify } from 'jose'
import { identify, web, human, join } from './members.js'
import { tools, check, Refused, expire, run, view } from './board.js'
import { handbook, renderPage, searchIndex } from './docs/render.mjs'
import { example } from './demo.js'

async function mcp(req, res, dispatch, payload) {
  const api = new McpServer({ name: 'work-board', version: '1.0.0' })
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
  'docs.css':['docs/docs.css','text/css'],
  'docs-icons.svg':['docs/docs-icons.svg','image/svg+xml'],
  ...Object.fromEntries(['docs.js','theme.js','docs-open.js','diagrams.js'].map(file => [file,['docs/'+file,'text/javascript']])),
  '': ['index.html','text/html'],
  'app.js': ['app.js','text/javascript'],
  'style.css': ['style.css','text/css'],
  'sora.woff2': ['node_modules/@fontsource/sora/files/sora-latin-600-normal.woff2','font/woff2'],
  'mermaid.js': ['node_modules/mermaid/dist/mermaid.min.js','text/javascript']
}

export function serve({file=':memory:',shared}={}) {
  const db = new DatabaseSync(file)
  db.exec('CREATE TABLE IF NOT EXISTS projects (path TEXT PRIMARY KEY, state TEXT NOT NULL)')
  if (shared) check(shared.projects && /^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/.test(shared.issuer))
  const projects = shared?.projects ?? {'/orchard/skyline/':example(),'/grove/dawn/':{
    name:'Dawn',people:[],items:[],activity:[],agents:[],docs:[],drafts:[],repos:{D:{needs:[]}}
  }}
  const keys = shared && createRemoteJWKSet(new URL('/cdn-cgi/access/certs',shared.issuer))
  for (const [path,config] of Object.entries(projects)) {
    check(/^\/[a-z0-9-]+\/[a-z0-9-]+\/$/.test(path))
    if (shared) check(config.audience && shared.origin.startsWith('https://'))
    for (const repo of Object.values(config.repos)) {
      check(repo.needs.every(dep => Object.hasOwn(config.repos,dep)))
      check(!repo.github || /^[\w.-]+\/[\w.-]+$/.test(repo.github))
    }
    const state = shared ? {name:config.name,repos:config.repos,members:[],people:[],agents:[],items:[],activity:[],docs:[],drafts:[]} : config
    db.prepare('INSERT OR IGNORE INTO projects VALUES (?,?)').run(path,JSON.stringify(state))
  }
  const load = db.prepare('SELECT state FROM projects WHERE path=?')
  const save = db.prepare('UPDATE projects SET state=? WHERE path=?')
  const streams = new Set()

  // One synchronous transaction covers identity, eligibility and reservation.
  // shortcut: one JSON row per project, split out activity when histories grow large.
  function transact(path, perform) {
    db.exec('BEGIN IMMEDIATE')
    let result, changed, p
    try {
      const row = load.get(path)
      check(row)
      p = JSON.parse(row.state)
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
    if (changed) for (const stream of streams) if (stream.path === path) stream.send(p)
    return result
  }

  const server = createServer(async (req,res) => {
    res.setHeader('Cache-Control','no-store')
    res.setHeader('X-Content-Type-Options','nosniff')
    res.setHeader('Referrer-Policy','no-referrer')
    res.setHeader('Content-Security-Policy',"default-src 'self'; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'")
    try {
      const port = server.address().port
      if (!shared) check(['127.0.0.1','localhost'].some(h => req.headers.host === h + ':' + port))
      const origin = shared?.origin || 'http://' + req.headers.host
      check(!req.headers.origin || req.headers.origin === origin)
      if (req.url === '/' && !shared) return res.writeHead(302,{Location:'/orchard/skyline/'}).end()
      const [,path,route] = req.url.match(/^(\/[a-z0-9-]+\/[a-z0-9-]+\/)((?:docs\/)?[a-z0-9.-]*)$/) || []
      check(path && Object.hasOwn(projects,path))
      let subject, expires
      if (shared) {
        const {payload} = await jwtVerify(req.headers['cf-access-jwt-assertion'],keys,{
          audience:projects[path].audience,issuer:shared.issuer,algorithms:['RS256'],requiredClaims:['exp']
        })
        expires = payload.exp * 1000
        if (route !== 'mcp') {
          check(payload.sub && payload.email)
          subject = payload.sub
        }
      }
      if (Object.hasOwn(assets,route)) {
        const [file,mime] = assets[route]
        return res.writeHead(200,{'Content-Type':mime+'; charset=utf-8'}).end(readFileSync(file))
      }
      const isMcp = route === 'mcp'
      if (req.method === 'POST' && route === 'logout') {
        res.setHeader('Set-Cookie','member=; Max-Age=0; HttpOnly; SameSite=Strict; Path='+path+(shared?'; Secure':''))
        return res.end()
      }
      if (req.method === 'POST' && route === 'login') {
        const {name} = await read(req)
        const person = transact(path,p => join(p,name,subject))
        res.setHeader('Set-Cookie','member='+encodeURIComponent(person)+'; HttpOnly; SameSite=Strict; Path='+path+(shared?'; Secure':''))
        return res.end('{}')
      }
      const person = decodeURIComponent(req.headers.cookie?.match(/(?:^|; *)member=([^;]+)/)?.[1] || '')
      function identity(p) {
        if (isMcp) return identify(p,req.headers.authorization,!shared)
        if (p.people.includes(person) && (!shared || p.members.some(m => m.person === person && m.subject === subject)))
          return web(person)
      }
      if (!transact(path,identity)) return res.writeHead(401).end()
      const dispatch = (name,args) => transact(path,p => {
        const me = identity(p)
        check(me && (!expires || expires > Date.now()))
        if (isMcp) return run(p,me,name,args)
        const result = human(p,me,name,args)
        if (name === 'board') result.local = !shared
        return result
      })
      if (req.method === 'GET' && route.startsWith('docs/')) {
        const site = handbook({name:projects[path].name,...dispatch('docs',{})})
        if (route === 'docs/search.json') return res.writeHead(200,{'Content-Type':'application/json'}).end(searchIndex(site))
        const page = site.pages.find(p => p.route === './'+route.slice(5))
        check(page)
        return res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'}).end(renderPage(site,page))
      }
      if (req.method === 'GET' && route === 'events') {
        let last = JSON.stringify(dispatch('board',{}))
        res.writeHead(200,{'Content-Type':'text/event-stream','X-Accel-Buffering':'no'})
        res.write('data: '+last+'\n\n')
        const stream = {path, res, expires, send(p) {
          if (expires && Date.now() >= expires) return res.end()
          const me = identity(p)
          if (!me || res.writableNeedDrain) return res.end()
          const next = JSON.stringify({...view(p,me),local:!shared})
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
    for (const path of Object.keys(projects)) transact(path, () => {})
    for (const {res,expires} of streams) {
      if (expires && Date.now() >= expires) res.end()
      else res.write(': keepalive\n\n')
    }
  },15000)
  server.on('close', () => {clearInterval(sweep); db.close()})
  return server
}

if (import.meta.main) {
  process.umask(0o077)
  const shared = process.env.BOARD_CONFIG && JSON.parse(readFileSync(process.env.BOARD_CONFIG))
  const file = shared ? 'shared.sqlite' : process.argv.includes('--demo') ? ':memory:' : 'local.sqlite'
  serve({file,shared}).listen(4827,'127.0.0.1', () => console.log(shared ? 'Listening on loopback' : 'Local Work Board at http://127.0.0.1:4827'))
}
