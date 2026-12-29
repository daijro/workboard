// Read-only inboxes, shared with everyone on a board. Mailboxes are opened with EXAMINE, so nothing in them changes, not even what is marked as read.
// Nothing here can send, mark, move or delete an email.
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import { resolveMx } from 'node:dns/promises'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { Worker } from 'node:worker_threads'
import { ImapFlow } from 'imapflow'
import { z } from 'zod'
import { canRead, check, get, record, Refused } from './board.js'

const year = 365 * 24 * 3600 * 1000, most = 5000, page = 40
const schema = `
CREATE TABLE IF NOT EXISTS mail_accounts(id INTEGER PRIMARY KEY AUTOINCREMENT, path TEXT NOT NULL, address TEXT NOT NULL, host TEXT NOT NULL, port INTEGER NOT NULL,
  user TEXT NOT NULL, secret TEXT NOT NULL, person TEXT NOT NULL, folders TEXT NOT NULL DEFAULT '{}', UNIQUE(path,address));
CREATE TABLE IF NOT EXISTS mails(id INTEGER PRIMARY KEY AUTOINCREMENT, path TEXT NOT NULL, account INTEGER NOT NULL, folder TEXT NOT NULL, uid INTEGER NOT NULL,
  message TEXT NOT NULL, thread TEXT NOT NULL, at INTEGER NOT NULL, sender TEXT NOT NULL, people TEXT NOT NULL, subject TEXT NOT NULL, text TEXT NOT NULL,
  quoted TEXT NOT NULL, files TEXT NOT NULL, UNIQUE(account,message));
CREATE INDEX IF NOT EXISTS mails_thread ON mails(path,thread);
CREATE INDEX IF NOT EXISTS mails_message ON mails(path,message);
CREATE INDEX IF NOT EXISTS mails_place ON mails(account,folder,uid);`

// A reply shows only what is new in it. What it quotes, and the signature, wait behind a click.
export function split(text) {
  const lines = text.replace(/\r/g,'').split('\n'), quote = l => /^\s*>/.test(l), blank = l => !l.trim()
  const wrote = /^\s*(On|Am|Le|El|Il|Op|Den)\b.{4,240}\b(wrote|schrieb|a écrit|escribió|ha scritto|schreef|skrev)\b[^\n]{0,80}:\s*$/i
  let cut = -1, after = 0
  for (let i = 0; i < lines.length && cut < 0; i++) {
    for (const n of [1,2,3]) if (cut < 0 && /^\s*(On|Am|Le|El|Il|Op|Den)\b/i.test(lines[i]) && wrote.test(lines.slice(i,i+n).join(' ').slice(0,400))) [cut,after] = [i,i+n]
    if (cut < 0 && /^\s*-{2,}\s*(Original Message|Ursprüngliche Nachricht|Message d'origine)\s*-{2,}\s*$/i.test(lines[i])) [cut,after] = [i,lines.length]
    if (cut < 0 && /^\s*\*?(From|Von|De):\*?\s/i.test(lines[i]) && i > 0 && lines.slice(i+1,i+5).some(l => /^\s*\*?(Sent|Date|Gesendet|Datum|Envoyé):\*?\s/i.test(l))) [cut,after] = [i,lines.length]
    if (cut < 0 && /^-- ?$/.test(lines[i])) [cut,after] = [i,lines.length]
    if (cut < 0 && i > 0 && quote(lines[i]) && lines.slice(i).every(l => quote(l) || blank(l))) [cut,after] = [i,lines.length]
  }
  if (cut < 0) return {text:text.trim(),quoted:''}
  // Some write below what they quote, or in between. Then only the first quoted block goes.
  let end = after
  while (end < lines.length && (quote(lines[end]) || blank(lines[end]))) end++
  if (end === after || !lines.slice(after,end).some(quote)) end = lines.length
  const shown = [...lines.slice(0,cut),...lines.slice(end)].join('\n').replace(/^\s*Sent from my \w[\w ]{1,30}$/im,'').trim()
  return shown ? {text:shown,quoted:lines.slice(cut,end).join('\n').trim()} : {text:text.trim(),quoted:''}
}

// The Real filter: what people write to each other, without newsletters, receipts, codes and automatic notices.
// It compares whole words, like a mail search does: x.com is not dropbox.com, and a line break or another apostrophe in between does not matter.
const phrase = list => new RegExp(`(?<![\\p{L}\\p{N}])(${list.map(t => t.match(/[\p{L}\p{N}]+/gu).join('[^\\p{L}\\p{N}]+')).join('|')})(?![\\p{L}\\p{N}])`,'iu')
const bulk = phrase(['unsubscribe',"don't email me again",'verification code','signed up to receive','subscription was renewed','new login','new device','confirm your email'])
const robot = phrase(['ko-fi.com','noreply','no-reply','notification','notifications','venmo.com','invoice','amexgms','feedback','x.com','stripe.com','paypro.com','payproglobal.com'])
export const real = (from,...texts) => !robot.test(from.name+' '+from.address) && !bulk.test(texts.join('\n'))

// Parses in a worker with little memory and little time. An email that breaks it is shown as unreadable, and the board goes on.
function reader() {
  let worker
  const stop = () => { worker?.terminate(); worker = undefined }
  const read = (source,html) => new Promise((resolve,reject) => {
    worker ??= new Worker(new URL('./mail-worker.js',import.meta.url),{resourceLimits:{maxOldGenerationSizeMb:192}}).on('error',() => {})
    const current = worker, done = (settle,value) => { clearTimeout(timer); current.removeAllListeners('message').removeAllListeners('exit'); settle(value) }
    const timer = setTimeout(() => { stop(); done(reject,Error('took too long')) },15000)
    current.once('message',m => m.error ? done(reject,Error(m.error)) : done(resolve,m))
    current.once('exit',() => { if (worker === current) worker = undefined; done(reject,Error('stopped')) })
    current.postMessage({source,html})
  })
  let last = Promise.resolve()
  // One at a time, so that a slow one is known by name.
  return {read:(...args) => last = last.catch(() => {}).then(() => read(...args)),stop}
}

async function serverOf(address) {
  const domain = address.split('@')[1], servers = (await resolveMx(domain).catch(() => [])).map(m => m.exchange.toLowerCase()).join(' ')
  check(!/protonmail/.test(servers),'Proton Mail has no direct access. Run Proton Mail Bridge on the computer this board runs on, and enter 127.0.0.1 as the server with the password from Bridge')
  check(!/outlook|office365/.test(servers),'Microsoft no longer lets programs in with a password. Forward the inbox to another account')
  for (const [sign,host] of [[/google/,'imap.gmail.com'],[/purelymail/,'imap.purelymail.com'],[/messagingengine/,'imap.fastmail.com'],[/icloud/,'imap.mail.me.com'],[/zoho/,'imap.zoho.com'],[/yahoo/,'imap.mail.yahoo.com']])
    if (sign.test(servers) || domain === host.replace('imap.','')) return host
  return 'imap.'+domain
}

// Proton Mail Bridge listens on this computer, with a certificate of its own. Anywhere else the connection must be encrypted and the certificate valid.
const local = host => host === '127.0.0.1'
const dial = ({host,port,user,password}) => new ImapFlow({host,port,secure:!local(host),...(local(host) && {tls:{rejectUnauthorized:false}}),
  auth:{user,pass:password},logger:false,disableAutoIdle:true,connectionTimeout:20000,greetingTimeout:15000,socketTimeout:60000})

// Another kind of source: a mail service that agents use over MCP, with search_mail and read_mail. Its host is a web address, its password a token,
// and its user the addresses whose emails belong here. It may hold private mail too: whatever has none of these addresses in it is dropped unread.
const service = a => a.host.startsWith('https://')
const listed = a => a.user.toLowerCase().split(/[\s,;]+/).filter(Boolean)
async function ask({host,password},name,args) {
  const res = await fetch(host,{method:'POST',redirect:'error',signal:AbortSignal.timeout(30000),headers:{Authorization:'Bearer '+password,'Content-Type':'application/json',Accept:'application/json, text/event-stream'},
    body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name,arguments:args}})})
  if ([401,403].includes(res.status)) throw Object.assign(Error('refused'),{authenticationFailed:true})
  const text = await res.text(), {result} = JSON.parse(text.split('\n').find(l => l.startsWith('data:'))?.slice(5) || text)
  if (!result) throw Error('no answer')
  if (result.isError) {
    // An id in between may be gone. Any other error passes, and the same email is asked for again.
    if (/\bno (such )?((e-?)?mail|message)\b|not found|does not exist/i.test(result.content?.[0]?.text)) return
    throw Error('no answer')
  }
  return result.structuredContent ?? JSON.parse(result.content[0].text)
}
const person = text => {
  const [,name,address] = String(text).match(/^(.{0,200}?)\s*<([^<>\s]{3,200})>$/) || [,'',String(text).trim().slice(0,200)]
  return {name:name.replace(/^"|"$/g,'').slice(0,120),address}
}

const attachments = (node,found = []) => {
  if (!node) return found
  const name = node.dispositionParameters?.filename || node.parameters?.name
  if (node.disposition === 'attachment' || (name && !node.childNodes)) found.push({part:node.part || '1',name:String(name || 'attachment').slice(0,200),type:String(node.type || '').slice(0,100),size:node.size || 0})
  for (const child of node.childNodes || []) attachments(child,found)
  return found.slice(0,50)
}

export function mailbox(db,{keyFile,announce = () => {},attached = () => [],open = dial,call = ask,every = 60000} = {}) {
  db.exec(schema)
  const columns = db.prepare('PRAGMA table_info(mails)').all().map(c => c.name)
  for (const column of ['real INTEGER','trashed TEXT']) if (!columns.includes(column.split(' ')[0])) db.exec('ALTER TABLE mails ADD COLUMN '+column)
  db.exec('CREATE INDEX IF NOT EXISTS mails_trashed ON mails(path,thread,trashed)')
  // The filter may have changed since these were stored.
  const sorted = []
  for (const m of db.prepare('SELECT id,sender,subject,text,quoted,real FROM mails').iterate()) {
    const now = Number(real(JSON.parse(m.sender),m.subject,m.text,m.quoted))
    if (now !== m.real) sorted.push([now,m.id])
  }
  for (const change of sorted) db.prepare('UPDATE mails SET real=? WHERE id=?').run(...change)
  // Passwords are encrypted with a key that is not in the database, and so not in its backups.
  let key
  if (!keyFile) key = randomBytes(32)
  else {
    if (!existsSync(keyFile)) writeFileSync(keyFile,randomBytes(32).toString('hex'),{mode:0o600,flag:'wx'})
    key = Buffer.from(readFileSync(keyFile,'utf8').trim(),'hex')
  }
  const seal = (text,about) => {
    const iv = randomBytes(12), c = createCipheriv('aes-256-gcm',key,iv).setAAD(Buffer.from(about)), body = Buffer.concat([c.update(text,'utf8'),c.final()])
    return [iv,c.getAuthTag(),body].map(b => b.toString('base64')).join('.')
  }
  const unseal = (sealed,about) => {
    const [iv,tag,body] = sealed.split('.').map(s => Buffer.from(s,'base64')), d = createDecipheriv('aes-256-gcm',key,iv).setAAD(Buffer.from(about)).setAuthTag(tag)
    return d.update(body,undefined,'utf8')+d.final('utf8')
  }
  const about = a => [a.path,a.address,a.host].join('\n')
  const accounts = db.prepare('SELECT * FROM mail_accounts WHERE path=? ORDER BY id'), everyone = db.prepare('SELECT * FROM mail_accounts ORDER BY id'), account = db.prepare('SELECT * FROM mail_accounts WHERE id=?')
  const state = new Map(), parser = reader()
  let closed, timer, moved = 0

  const passwordOf = a => { try { return unseal(a.secret,about(a)) } catch { throw Error('Sign in again') } }
  async function visit(a,work) {
    const password = passwordOf(a), client = open({...a,password})
    client.on?.('error',() => {})
    try {
      await client.connect()
      return await work(client,folder => client.mailboxOpen(folder,{readOnly:true}))
    } finally { await client.logout?.().catch(() => client.close?.()) }
  }

  // Both sides of a conversation: what came in and what was sent. Gmail keeps them together in one folder.
  async function foldersOf(client,a) {
    const list = await client.list(), use = u => list.find(f => f.specialUse === u)?.path
    if (/gmail/.test(a.host) && use('\\All')) return [use('\\All')]
    return [...new Set(['INBOX',use('\\Sent'),use('\\Archive')].filter(Boolean))]
  }

  const known = db.prepare('SELECT thread,trashed FROM mails WHERE path=? AND message=?')
  const insert = db.prepare(`INSERT INTO mails(path,account,folder,uid,message,thread,at,sender,people,subject,text,quoted,files,real,trashed) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
    ON CONFLICT(account,message) DO UPDATE SET folder=excluded.folder, uid=excluded.uid, thread=excluded.thread`)
  const adopt = db.prepare('UPDATE mails SET thread=? WHERE path=? AND thread=?')
  function store(a,folder,uid,m,files) {
    const message = m.message || `<${uid}.${folder}@${a.address}>`, refs = [...new Set(m.refs)].filter(r => r !== message)
    const before = known.get(a.path,message), thread = m.thread || before?.thread || refs.map(r => known.get(a.path,r)?.thread).find(Boolean) || refs[0] || message
    const [text,quoted] = Object.values(split(m.text)).map(part => part.slice(0,50000)), from = m.from || {name:'',address:'unknown'}
    insert.run(a.path,a.id,folder,uid,message,thread,m.at,JSON.stringify(from),JSON.stringify({to:m.to,cc:m.cc}),m.subject,text,quoted,JSON.stringify(files),Number(real(from,m.subject,text,quoted)),before?.trashed ?? null)
    // Answers may arrive before what they answer.
    if (thread !== message) adopt.run(thread,a.path,message)
  }

  async function take(client,a,folder,uids) {
    for await (const mail of client.fetch(uids.join(','),{uid:true,internalDate:true,bodyStructure:true,source:{maxLength:3_000_000}},{uid:true})) {
      const at = new Date(mail.internalDate || 0).getTime(), files = attachments(mail.bodyStructure)
      let m
      try { m = await parser.read(mail.source) } catch { m = {refs:[],to:[],cc:[],subject:'',text:'This email could not be read here. Open it in your mail program.'} }
      if (closed || !account.get(a.id)) return
      store(a,folder,mail.uid,{...m,at:Math.min(m.at || at,at || Infinity) || Date.now()},files)
    }
  }

  // Newest first here too. The service does not say which email answers which, so those with the same subject and the same person are one conversation.
  // Colleagues also answer from an address of their own. Such an answer belongs here if its conversation is here already. Because answers are read
  // before what they answer, everything is looked at a second time, once.
  const here = db.prepare('SELECT 1 FROM mails WHERE path=? AND thread=? LIMIT 1')
  const stuck = new Map()
  async function syncService(a) {
    const source = {...a,password:passwordOf(a)}, ours = listed(a), team = new Set(ours.map(who => who.split('@')[1])), f = JSON.parse(a.folders).all || {}, newest = (await call(source,'search_mail',{limit:1}))?.mails?.[0]?.id || 0
    f.top ??= newest
    f.back ??= f.top + 1
    for (let step = 0; f.top < newest || f.back > 1 || (f.again ??= f.top + 1) > 1; step++) {
      const id = f.top < newest ? ++f.top : f.back > 1 ? --f.back : --f.again
      let mail
      try { mail = await call(source,'read_mail',{id}) } catch (e) {
        // Next round goes on here. An email that can never be read must not hold up the others, so after ten rounds it is left out.
        const n = stuck.get(a.id)?.id === id ? stuck.get(a.id).n+1 : 1
        stuck.set(a.id,{id,n})
        if (e.authenticationFailed || n < 10) throw e
      }
      if (closed || !account.get(a.id)) return
      const from = person(mail?.from?.[0] || ''), to = (mail?.to || []).map(person), cc = (mail?.cc || []).map(person), mine = who => ours.includes(who.address.toLowerCase())
      const subject = String(mail?.subject || '').slice(0,300).trim(), about = title(subject), people = [from,...to,...cc], inside = who => team.has(who.address.toLowerCase().split('@')[1])
      const talk = who => `service ${a.id} ${who.address.toLowerCase()} ${about.toLowerCase()}`, outside = people.filter(who => !inside(who)), ongoing = outside.map(talk).find(t => here.get(a.path,t))
      const wanted = mail && (people.some(mine) || (ongoing && people.some(inside) && subject !== about && subject.endsWith(about)))
      if (wanted) {
        store(a,'all',id,{message:`<${id}.${a.id}@service>`,refs:[],thread:ongoing || talk(outside[0] || people.find(who => !mine(who)) || from),at:Date.parse(mail.received) || Date.now(),from,to,cc,subject,text:String(mail.text || '')},
          (mail.attachments || []).slice(0,50).map(file => ({name:String(file.name ?? file).slice(0,200)})))
      }
      if (step % 20 === 19 || wanted || (f.top >= newest && f.back <= 1 && !(f.again > 1))) db.prepare('UPDATE mail_accounts SET folders=? WHERE id=?').run(JSON.stringify({all:f}),a.id)
      if (step % 20 === 19) announce(a.path)
    }
    announce(a.path)
  }

  // Newest first, so that a big inbox is useful after seconds. It goes on where it stopped.
  async function sync(a) {
    if (service(a)) return syncService(a)
    await visit(a,async (client,look) => {
      const folders = JSON.parse(a.folders), save = () => db.prepare('UPDATE mail_accounts SET folders=? WHERE id=?').run(JSON.stringify(folders),a.id)
      for (const folder of await foldersOf(client,a)) {
        const box = await look(folder), validity = String(box.uidValidity)
        if (folders[folder]?.validity !== validity) folders[folder] = {validity}
        const f = folders[folder], all = (await client.search({since:new Date(Date.now() - year)},{uid:true}) || []).sort((x,y) => y - x).slice(0,most)
        // Everything from back to top is here. New ones follow upwards, older ones downwards, so a stop in between loses nothing.
        f.top ??= all[0] || 0
        f.back ??= f.top + 1
        for (const [mark,uids] of [['top',all.filter(uid => uid > f.top).reverse()],['back',all.filter(uid => uid < f.back)]])
          for (let n = 0; n < uids.length; n += 25) {
            const part = uids.slice(n,n+25)
            await take(client,a,folder,part)
            if (closed || !account.get(a.id)) return
            f[mark] = part.at(-1)
            save()
            announce(a.path)
          }
        save()
        // What was deleted there disappears here too, unless a task needs it.
        const there = new Set(all), oldest = Date.now() - year, kept = attached(a.path)
        const gone = db.prepare('SELECT id,uid,thread FROM mails WHERE account=? AND folder=? AND at>?').all(a.id,folder,oldest)
          .filter(m => !there.has(m.uid) && all.length < most && !kept.some(k => k.id === m.id || (k.whole && threadOf(a.path,k.id) === m.thread)))
        for (const m of gone) db.prepare('DELETE FROM mails WHERE id=?').run(m.id)
        if (gone.length) announce(a.path)
      }
    })
  }

  async function round() {
    for (const a of everyone.all()) {
      if (closed) return
      const before = state.get(a.id)
      if (before === undefined) state.set(a.id,'Reading')
      try { await sync(a); state.set(a.id,'') }
      catch (e) { state.set(a.id,e.authenticationFailed ? 'The mail server refused the password. Sign in again' : e.message === 'Sign in again' ? e.message : 'The mail server does not answer') }
      if (!closed && before !== state.get(a.id)) announce(a.path)
    }
  }
  let running
  const go = () => running ??= round().catch(() => {}).finally(() => { running = undefined; if (!closed && every) { timer = setTimeout(go,every); timer.unref() } })

  const threadOf = (path,id) => db.prepare('SELECT thread FROM mails WHERE path=? AND id=?').get(path,id)?.thread
  const inThread = db.prepare('SELECT * FROM mails WHERE path=? AND thread=? ORDER BY at,id')
  // The same email can be in two inboxes of a board. It is shown once.
  const once = rows => [...new Map(rows.toReversed().map(m => [m.message,m])).values()].reverse()
  // The addresses that are us.
  const own = a => service(a) ? listed(a) : [a.address.toLowerCase()]
  const title = subject => subject.replace(/^(\s*(re|fwd?|aw|wg|sv|tr)\s*(\[\d+\])?:)+/i,'').trim() || 'No subject'
  const called = who => who.name || who.address

  const reads = {
    mail_threads(path,args) {
      const {account:id,search,before,real:only,trash} = z.strictObject({real:z.boolean().optional(),trash:z.boolean().optional(),account:z.int().positive().optional(),search:z.string().trim().max(200).optional(),before:z.number().optional()}).parse(args)
      const like = search ? '%'+search.replace(/[\\%_]/g,'\\$&')+'%' : null
      const rows = db.prepare(`SELECT thread, MAX(at) AS last FROM mails WHERE path=?1 AND (?2 IS NULL OR account=?2) AND (?3 IS NULL OR subject LIKE ?3 ESCAPE '\\' OR text LIKE ?3 ESCAPE '\\' OR sender LIKE ?3 ESCAPE '\\' OR people LIKE ?3 ESCAPE '\\') AND (?5 = 0 OR real = 1)
        AND EXISTS(SELECT 1 FROM mails AS m WHERE m.path=mails.path AND m.thread=mails.thread AND m.trashed IS NULL) = ?6
        GROUP BY thread HAVING last < ?4 ORDER BY last DESC LIMIT ${page+1}`).all(path,id ?? null,like,before ?? 8.64e15,Number(only ?? false),Number(!trash))
      const ours = new Set(accounts.all(path).flatMap(own))
      return {more:rows.length > page,threads:rows.slice(0,page).map(({thread,last}) => {
        const every = inThread.all(path,thread), mails = once(every), end = mails.at(-1), senders = mails.map(m => JSON.parse(m.sender))
        const others = [...new Map(mails.flatMap(m => [JSON.parse(m.sender),...JSON.parse(m.people).to]).filter(w => !ours.has(w.address.toLowerCase())).map(w => [w.address.toLowerCase(),called(w)])).values()]
        return {thread,last,count:mails.length,subject:title(mails[0].subject),people:others.length ? others.slice(0,4) : [called(senders[0])],from:senders.at(-1),text:end.text.slice(0,160),accounts:[...new Set(every.map(m => m.account))],top:Math.max(...every.map(m => m.id)),...(trash && {by:end.trashed})}
      })}
    },
    mail_thread(path,args) {
      const {thread,id} = z.strictObject({thread:z.string().max(1000).optional(),id:z.int().positive().optional()}).parse(args), found = thread ?? threadOf(path,id), sources = new Map(accounts.all(path).map(a => [a.id,a])), every = found ? inThread.all(path,found) : [], mails = once(every).slice(-300)
      check(mails.length,'This email is no longer here')
      return {thread:found,top:Math.max(...every.map(m => m.id)),trashed:every.every(m => m.trashed),subject:title(mails[0].subject),mails:mails.map(({id,account,at,sender,people,subject,text,quoted,files}) => ({id,account,at,from:JSON.parse(sender),...JSON.parse(people),subject,text,quoted,files:JSON.parse(files).map(({name,size,part}) => ({name,size,open:Boolean(part)})),original:!service(sources.get(account) || {host:''})}))}
    }
  }

  return {
    reads,
    async add(path,me,args) {
      const parsed = z.strictObject({address:z.string().trim().toLowerCase().max(200).regex(/^[^\s@]+@[a-z0-9.-]+\.[a-z]{2,}$/),password:z.string().min(1).max(500),host:z.string().trim().max(200).regex(/^([a-z0-9.-]*|https:\/\/[a-z0-9.-]+\/[\w/.-]*)$/i).optional(),user:z.string().trim().max(1000).optional()}).safeParse(args)
      check(parsed.success,'Check the address and the server')
      const {address,password} = parsed.data, host = parsed.data.host || await serverOf(address), a = {path,address,host,port:local(host) ? 1143 : 993,user:parsed.data.user || address}
      check(!service(a) || (listed(a).length && listed(a).every(who => who.includes('@')) && a.user !== address),'Enter the addresses whose emails belong here as the user name, separated by commas')
      const client = service(a) ? {connect:() => call({...a,password},'search_mail',{limit:1})} : open({...a,password})
      client.on?.('error',() => {})
      try { await client.connect(); if (!service(a)) await foldersOf(client,a) }
      catch (e) { throw new Refused(e.authenticationFailed ? 'The mail server refused this. Many providers want an app password here, not your normal one' : 'Cannot reach '+host+'. Enter the IMAP server of your provider') }
      finally { await client.logout?.().catch(() => client.close?.()) }
      db.prepare(`INSERT INTO mail_accounts(path,address,host,port,user,secret,person) VALUES(?,?,?,?,?,?,?)
        ON CONFLICT(path,address) DO UPDATE SET host=excluded.host, port=excluded.port, user=excluded.user, secret=excluded.secret`).run(path,address,host,a.port,a.user,seal(password,about(a)),me.person)
      const {id} = accounts.all(path).find(x => x.address === address)
      state.set(id,'Reading')
      clearTimeout(timer)
      if (every) Promise.resolve(running).then(go)
      return {id}
    },
    remove(path,me,args) {
      const {id} = z.strictObject({id:z.int().positive()}).parse(args), a = accounts.all(path).find(a => a.id === id)
      check(a && a.person === me.person,'Only '+(a?.person || 'the person who signed it in')+' can sign it out')
      db.prepare('DELETE FROM mails WHERE account=?').run(id)
      db.prepare('DELETE FROM mail_accounts WHERE id=?').run(id)
      state.delete(id)
      return {address:a.address}
    },
    // Only off this board, for everyone on it. A conversation is in the trash while all of its emails are, so a new answer brings it back,
    // and so does one that arrived before the person saw it: top is the newest email they had.
    trash(path,me,args) {
      const {thread,top,back} = z.strictObject({thread:z.string().max(1000),top:z.int().positive(),back:z.boolean().default(false)}).parse(args)
      check(db.prepare('UPDATE mails SET trashed=? WHERE path=? AND thread=? AND id<=?').run(back ? null : me.person,path,thread,top).changes,'This email is no longer here')
      moved++
      announce(path)
      return {thread}
    },
    renamed(path,from,to) {
      for (const [table,column] of [['mail_accounts','person'],['mails','trashed']]) db.prepare(`UPDATE ${table} SET ${column}=? WHERE path=? AND ${column}=?`).run(to,path,from)
    },
    has:(path,id) => Boolean(threadOf(path,id)),
    summary:path => ({accounts:accounts.all(path).map(a => ({id:a.id,address:a.address,own:own(a),person:a.person,state:state.get(a.id) ?? 'Reading'})),moved,
      last:db.prepare('SELECT COALESCE(MAX(id),0) AS n FROM mails WHERE path=?').get(path).n}),
    // For the task it is attached to, or a text that mentions it.
    cards:(path,list) => list.map(({id,whole}) => {
      const m = db.prepare('SELECT * FROM mails WHERE path=? AND id=?').get(path,id), mails = m && whole ? once(inThread.all(path,m.thread)) : [m], end = mails.at(-1)
      return m ? {id,whole,count:mails.length,from:JSON.parse(end.sender),subject:title(m.subject),at:end.at,text:end.text.slice(0,200)} : {id,gone:true}
    }),
    letters:(path,list) => list.flatMap(({id,whole}) => {
      const m = db.prepare('SELECT * FROM mails WHERE path=? AND id=?').get(path,id)
      return (!m ? [] : whole ? once(inThread.all(path,m.thread)).slice(-20) : [m]).map(m => ({id:m.id,from:JSON.parse(m.sender),...JSON.parse(m.people),subject:m.subject,at:new Date(m.at).toISOString(),text:m.text.slice(0,6000),files:JSON.parse(m.files).map(f => f.name)}))
    }),
    // The email as it was sent, or one of its files, straight from the mail server.
    async fetch(path,id,n) {
      const m = db.prepare('SELECT * FROM mails WHERE path=? AND id=?').get(path,id), a = m && account.get(m.account)
      check(a,'This email is no longer here')
      check(!service(a),'Only in your mail program')
      const file = n === undefined ? undefined : JSON.parse(m.files)[n]
      check(n === undefined || file)
      return visit(a,async (client,look) => {
        const box = await look(m.folder)
        check(String(box.uidValidity) === JSON.parse(a.folders)[m.folder]?.validity,'This email is no longer there')
        if (file) {
          const {content} = await client.download(String(m.uid),file.part,{uid:true,maxBytes:30_000_000}), chunks = []
          check(content,'This file is no longer there')
          for await (const chunk of content) chunks.push(chunk)
          return {name:file.name,body:Buffer.concat(chunks)}
        }
        const mail = await client.fetchOne(String(m.uid),{source:{maxLength:10_000_000}},{uid:true})
        check(mail,'This email is no longer there')
        const {html,text} = await parser.read(mail.source,true)
        return {html,text}
      })
    },
    start:go,
    close() { closed = true; clearTimeout(timer); parser.stop() }
  }
}

// A person puts an email on a task. From then on whoever can read the task can read that email, agents included.
export function attach(p,me,args,has) {
  const {id,mail,whole} = z.strictObject({id:z.int().positive(),mail:z.int().positive(),whole:z.boolean().default(false)}).parse(args), item = get(p,id)
  check(canRead(p,item,me) && has(mail),'This email is no longer here')
  item.mails = (item.mails || []).filter(m => m.id !== mail).concat({id:mail,whole})
  check(item.mails.length <= 50,'Too many emails on one task')
  record(p,me,'attached an email',item)
  return {id}
}
export function detach(p,me,args) {
  const {id,mail} = z.strictObject({id:z.int().positive(),mail:z.int().positive()}).parse(args), item = get(p,id)
  check(canRead(p,item,me) && item.mails?.some(m => m.id === mail))
  item.mails = item.mails.filter(m => m.id !== mail)
  if (!item.mails.length) delete item.mails
  record(p,me,'took an email off',item)
  return {id}
}
