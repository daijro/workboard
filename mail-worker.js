// Takes emails apart, away from the board itself: anyone can send one, and none of them may hold up the board. See reader() in mail.js.
import { parentPort } from 'node:worker_threads'
import { simpleParser } from 'mailparser'

const people = field => (Array.isArray(field) ? field : [field]).flatMap(f => f?.value || []).flatMap(v => v.group || [v])
  .filter(v => v.address).map(v => ({name:(v.name || '').slice(0,120),address:v.address.slice(0,200)})).slice(0,100)

// The library wraps lines at 80 letters, which looks torn in a chat. It never wraps at a hard space.
const words = async html => {
  const solid = html.slice(0,2_000_000).replace(/>([^<]+)/g,(raw,text) => '>'+text.replace(/\s+/g,'\u00a0'))
  const {text} = await simpleParser('Content-Type: text/html; charset=utf-8\r\nContent-Transfer-Encoding: base64\r\n\r\n'+Buffer.from(solid).toString('base64').replace(/.{76}/g,'$&\r\n'),{skipImageLinks:true,skipTextToHtml:true})
  return (text || '').replace(/\u00a0/g,' ').replace(/^[ \t]*\[[^\]\n]*\][ \t]*$/gm,'').replace(/[ \t]+$/gm,'').replace(/\s\[(https?:[^\]\s]+)\]/g,' [$1]').replace(/\n{3,}/g,'\n\n').trim()
}

parentPort.on('message',async ({source,html}) => {
  try {
    const m = await simpleParser(Buffer.from(source),{skipTextToHtml:true,skipHtmlToText:true})
    const text = m.html && await words(m.html) || m.text || (m.html || m.attachments.length ? '' : ' ')
    parentPort.postMessage({message:m.messageId,refs:[m.references || [],m.inReplyTo || []].flat(),at:m.date?.getTime(),from:people(m.from)[0],
      to:people(m.to),cc:people(m.cc),subject:(m.subject || '').slice(0,300),text:text.slice(0,200_000),html:html ? m.html || '' : undefined})
  } catch (e) { parentPort.postMessage({error:e.message}) }
})
