// A stdio-only client needs just this file and Node. Identity stays on the HTTP server.
import { createInterface } from 'node:readline'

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
for await (const line of createInterface({input:process.stdin})) {
  let request
  try {
    request = JSON.parse(line)
    const response = await fetch(url,{method:'POST',headers,body:line,redirect:'error',signal:AbortSignal.timeout(30000)})
    if (!response.ok) throw Error()
    if (response.status !== 202) console.log(JSON.stringify(await response.json()))
  } catch {
    if (request?.id != null) console.log(JSON.stringify({jsonrpc:'2.0',id:request.id,error:{code:-32000,message:'Board unavailable or access denied'}}))
  }
}
