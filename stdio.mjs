// A stdio-only client needs just this file and Node. Identity stays on the HTTP server.
// With arguments it calls one tool and prints the answer: node stdio.mjs claim '{"id":4}'. `tools` lists them all. `import-docs <folder>` uploads a handbook. `skills <folder>` brings the board's skills there up to date.
// `watch` stays connected and prints one line of JSON for each thing that happens, watch '{"mine":true}' only for what concerns this agent.
import { createInterface } from 'node:readline'
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'

const { BOARD_URL, BOARD_TOKEN, CF_ACCESS_CLIENT_ID, CF_ACCESS_CLIENT_SECRET } = process.env
const url = new URL(BOARD_URL)
if (!BOARD_TOKEN || !(url.protocol === 'https:' ||
    (url.protocol === 'http:' && ['localhost','127.0.0.1'].includes(url.hostname)))) {
  throw Error('Supply a board token and HTTPS or loopback MCP URL')
}
const headers = {Authorization:'Bearer '+BOARD_TOKEN, 'Content-Type':'application/json', Accept:'application/json, text/event-stream'}
if (CF_ACCESS_CLIENT_ID && CF_ACCESS_CLIENT_SECRET) {
  headers['CF-Access-Client-Id'] = CF_ACCESS_CLIENT_ID
  headers['CF-Access-Client-Secret'] = CF_ACCESS_CLIENT_SECRET
}
async function send(line) {
  const response = await fetch(url,{method:'POST',headers,body:line,redirect:'manual',signal:AbortSignal.timeout(30000)})
  if (response.status >= 300 && response.status < 400 || response.headers.get('content-type')?.startsWith('text/html'))
    throw Error('Cloudflare wants a new sign-in. Ask your person to reconnect the VPN (WARP) on this computer, then try again.')
  if (response.status === 401) throw Error('The board does not know this token. Ask your person for a new one.')
  if (response.status === 429) throw Error('Too many calls in one minute. Wait '+response.headers.get('retry-after')+' seconds, then go on. board returns every item in one call.')
  if (!response.ok) throw Error('Board unavailable or access denied')
  return response.status === 202 ? undefined : response.json()
}

async function call(name,args,method = 'tools/call') {
  const {result,error} = await send(JSON.stringify({jsonrpc:'2.0',id:1,method,params:{name,arguments:args}}))
  if (error || result.isError) throw Error(error?.message || result.content[0].text)
  return result.tools ? JSON.stringify(result.tools.map(({name,description,inputSchema}) => ({name,description,inputSchema})),null,1) : result.content[0].text
}

// Writes only what changed. A linked folder belongs to someone else, so it stays as it is.
async function saveSkills(folder) {
  for (const {name,text} of JSON.parse(await call('skills',{})).skills) {
    const to = folder+'/'+name
    if (!/^[a-z0-9-]+$/.test(name) || lstatSync(to,{throwIfNoEntry:false})?.isSymbolicLink()) continue
    const old = existsSync(to+'/SKILL.md') && readFileSync(to+'/SKILL.md','utf8')
    if (old === text) continue
    mkdirSync(to,{recursive:true})
    writeFileSync(to+'/SKILL.md',text)
    console.log((old === false ? 'New: ' : 'Updated: ')+name)
  }
}

// Whatever happened while the line was down comes first when it is back.
async function watch(options) {
  let since, wait = 1
  // Ends with the watcher that started it, however that ends.
  process.on('disconnect',() => process.exit())
  for (;;) {
    const to = new URL(url)
    to.protocol = to.protocol.replace('http','ws')
    for (const [k,v] of Object.entries({...options,...(since !== undefined && {since})})) to.searchParams.set(k,v)
    await new Promise(resolve => {
      const ws = new WebSocket(to,{headers})
      ws.onmessage = ({data}) => {
        const {what,next} = JSON.parse(data)
        wait = 1
        if (what === 'connected') {
          since ??= next
          console.error('Connected')
        } else {
          since = Math.max(since,next)
          console.log(data)
        }
      }
      ws.onerror = () => {}
      ws.onclose = resolve
    })
    // An ordinary call says why it did not work.
    console.error('Disconnected. '+await send('{"jsonrpc":"2.0","id":1,"method":"tools/list"}').then(() => 'Trying again',e => e.message))
    await new Promise(resolve => setTimeout(resolve,wait*1000))
    wait = Math.min(wait*2,60)
  }
}

let [tool,args] = process.argv.slice(2)
if (tool) {
  try {
    if (tool === 'watch') await watch(JSON.parse(args || '{}'))
    if (tool === 'import-docs') {
      const pages = readdirSync(args,{recursive:true}).map(file => file.replaceAll('\\','/')).filter(file => file.endsWith('.md'))
        .map(file => ({file,raw:readFileSync(args+'/'+file,'utf8')}))
      args = JSON.stringify({pages,...(['--add','--replace'].includes(process.argv[4]) && {[process.argv[4].slice(2)]:true})})
      tool = 'import_docs'
    }
    // With JSON it is a call like any other, not a folder of that name.
    if (tool === 'skills' && !args?.trim().startsWith('{')) {
      if (!args) throw Error('Name the folder you load skills from')
      await saveSkills(args)
    } else console.log(await call(tool,JSON.parse(args || '{}'),tool === 'tools' ? 'tools/list' : undefined))
  } catch(e) {
    console.error(e.message)
    process.exitCode = 1
  }
} else for await (const line of createInterface({input:process.stdin})) {
  let request
  try {
    request = JSON.parse(line)
    const answer = await send(line)
    if (answer) console.log(JSON.stringify(answer))
  } catch(e) {
    if (request?.id != null) console.log(JSON.stringify({jsonrpc:'2.0',id:request.id,error:{code:-32000,message:e.message}}))
  }
}
