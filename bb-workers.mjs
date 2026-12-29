// Optional, for people whose agents run in bb. Shows who works on an item, with the names and faces of their souls.
// node bb-workers.mjs 12 thr_abc Harbor   Threads, souls or plain names. Without any it clears them. Add --confidential in a chat for confidential work. BOARD_URL and BOARD_TOKEN as for stdio.mjs.
import { execFileSync } from 'node:child_process'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { crc32, deflateSync } from 'node:zlib'

function bb(...args) {
  try { return JSON.parse(execFileSync('bb',[...args,'--json'],{encoding:'utf8',stdio:['ignore','pipe','ignore']})) } catch { return null }
}

export function png({size,background,pixels},scale = 4) {
  const side = size * scale, row = side * 3 + 1, raw = Buffer.alloc(side * row)
  for (let y = 0; y < side; y++) for (let x = 0; x < side; x++)
    raw.writeUIntBE(parseInt((pixels[Math.floor(y / scale) * size + Math.floor(x / scale)] ?? background).slice(1),16),y * row + 1 + x * 3,3)
  const chunk = (type,data) => {
    const body = Buffer.concat([Buffer.from(type),data]), out = Buffer.alloc(body.length + 8)
    out.writeUInt32BE(data.length)
    body.copy(out,4)
    out.writeUInt32BE(crc32(body),body.length + 4)
    return out
  }
  const head = Buffer.alloc(13)
  head.writeUInt32BE(side,0)
  head.writeUInt32BE(side,4)
  head.set([8,2],8)
  return 'data:image/png;base64,'+Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',head),chunk('IDAT',deflateSync(raw)),chunk('IEND',Buffer.alloc(0))]).toString('base64')
}

if (import.meta.main) {
  const [id,...who] = process.argv.slice(2).filter(a => a !== '--confidential'), isChatConfidential = process.argv.includes('--confidential')
  const root = who.length && bb('plugin','list')?.plugins.find(p => p.id === 'souls')?.rootDir
  // The souls plugin draws the faces. Without it, or if a new version of it works differently, the board shows a logo or a plain icon.
  const draw = root && await import(pathToFileURL(root+'/portrait.ts')).then(m => m.drawPortrait,() => {})
  const souls = root && bb('souls','list') || []
  const agents = who.map(name => {
    const thread = name.startsWith('thr_')
    const soul = thread ? root && bb('souls','current','--thread',name) : souls.find(s => s.name.toLowerCase() === name.toLowerCase())
    const {title,providerId} = thread && bb('thread','show',name)?.thread || {}, app = {'claude-code':'claude',codex:'chatgpt'}[providerId]
    let picture
    try { picture = png(draw(soul.id,soul.emoji,soul.look ?? null)) } catch {}
    return {name:(soul?.name || title || name).slice(0,60),...(thread && {thread:(title || name).slice(0,120)}),...(app && {app}),picture}
  })
  execFileSync(process.execPath,[fileURLToPath(new URL('stdio.mjs',import.meta.url)),'workers',JSON.stringify({id:Number(id),agents,isChatConfidential})],{stdio:'inherit'})
}
