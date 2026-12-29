import { databaseFile } from '../storage.js'
import { DatabaseSync } from 'node:sqlite'
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { createHash } from 'node:crypto'
import { buildSite, rebuildPage, searchIndex } from './render.mjs'
import { check, record, Refused } from '../board.js'

export function compileDocs(path,dir) {
  const files = []
  function collect(folder) {
    for (const entry of readdirSync(folder,{withFileTypes:true})) {
      if (entry.name.startsWith('.')) continue
      const full = join(folder,entry.name)
      if (entry.isDirectory()) collect(full)
      else if (entry.isFile() && entry.name.endsWith('.md')) {
        const file = relative(dir,full).replaceAll('\\','/')
        check(/^[\w./-]+$/.test(file) && !file.startsWith('_board'), 'Use URL-safe Markdown filenames outside _board')
        files.push({file,raw:readFileSync(full,'utf8')})
      }
    }
  }
  collect(dir)
  check(files.length,'No Markdown pages')
  return compile(path,files)
}

function compile(path,files,outside) {
  const site = buildSite(files,{base:path+'docs/',outside})
  check(new Set(site.pages.map(p=>p.route)).size === site.pages.length && !site.pages.some(p=>p.route===path+'docs/search.json'),'Duplicate or reserved route')
  return site
}

// Pages sent by an agent. The same rules as a folder, and the reason in words it can act on.
export function compilePages(path,pages,outside) {
  for (const {file} of pages) check(/^[\w./-]+\.md$/.test(file) && !file.split('/').some(part => !part || part.startsWith('.')) && !file.startsWith('_board'),'Use URL-safe Markdown filenames outside _board')
  try { return compile(path,pages.map(({file,raw}) => ({file,raw})),outside) }
  catch (e) { throw new Refused(e.message || 'Duplicate or reserved route') }
}

// Whether a page and its heading are on the board.
const onBoard = (db,path) => {
  const target = db.prepare(`SELECT 1 FROM pages WHERE path=? AND json_extract(meta,'$.file')=? AND instr(html,?)`)
  return (file,anchor) => target.get(path,file,anchor ? 'id="'+anchor+'"' : '<')
}

// New pages next to the ones that are there, inside the caller's transaction.
export function addPages(db,path,p,actor,pages) {
  const exists = onBoard(db,path)
  for (const {file} of pages) check(!exists(file),file+' is on the board already. Change it with edit_doc')
  const site = compilePages(path,pages,exists)
  const insert = db.prepare('INSERT INTO pages VALUES (?,?,?,?,?)')
  for (const {html,body,slugs,links,...meta} of site.pages) insert.run(path,meta.route,JSON.stringify(meta),html,body)
  const index = JSON.parse(db.prepare('SELECT data FROM indexes WHERE path=?').get(path).data)
  db.prepare('UPDATE indexes SET data=? WHERE path=?').run(JSON.stringify(index.concat(JSON.parse(searchIndex(site)))),path)
  record(p,actor,'added '+site.pages.length+' docs pages')
  return site.pages.length
}

// Replaces the handbook inside the caller's transaction.
export function placePages(db,path,p,actor,site) {
  db.prepare('DELETE FROM pages WHERE path=?').run(path)
  const insert = db.prepare('INSERT INTO pages VALUES (?,?,?,?,?)')
  const index = searchIndex(site)
  for (const {html,body,slugs,links,...meta} of site.pages) insert.run(path,meta.route,JSON.stringify(meta),html,body)
  db.prepare('INSERT OR REPLACE INTO indexes VALUES (?,?)').run(path,index)
  // Pages start closed to the agents of others. What this person opened before stays open.
  p.pages = {person:actor.person,open:p.pages?.person === actor.person ? p.pages.open : []}
  record(p,actor,'imported '+site.pages.length+' docs pages')
  return site.pages.length
}

export function importDocs(db,path,dir,actor,site=compileDocs(path,dir)) {
  check(db.prepare('SELECT 1 FROM projects WHERE path=?').get(path),'Unknown project')
  check([actor.person,actor.agent,actor.thread].every(s => typeof s === 'string' && /^[\w .:-]{1,80}$/.test(s)), 'Supply person, agent and thread labels')
  const own = !db.isTransaction
  if (own) db.exec('BEGIN IMMEDIATE')
  try {
    const p = JSON.parse(db.prepare('SELECT state FROM projects WHERE path=?').get(path).state)
    placePages(db,path,p,actor,site)
    db.prepare('UPDATE projects SET state=? WHERE path=?').run(JSON.stringify(p),path)
    if (own) db.exec('COMMIT')
  } catch(e) {
    if (own) db.exec('ROLLBACK')
    throw e
  }
  return site.pages.length
}

// shortcut: the largest pages are archives of several MB, and rendering one would stall the board.
export const editable = 500000
const revision = body => createHash('sha256').update(body).digest('hex').slice(0,12)
const getPage = (db,path,route) => db.prepare('SELECT meta, body FROM pages WHERE path=? AND route=?').get(path,route)

export function readDoc(db,path,{route,offset=0,version},size) {
  const page = getPage(db,path,route)
  check(page)
  const body = version ? db.prepare('SELECT body FROM versions WHERE path=? AND route=? AND n=?').get(path,route,version)?.body : page.body
  check(body !== undefined,'Unknown version')
  const versions = db.prepare('SELECT n, at, actor, note FROM versions WHERE path=? AND route=? ORDER BY n DESC').all(path,route)
    .map(({n,at,actor,note}) => ({version:n,at,by:actor && JSON.parse(actor),note}))
  return {text:body.slice(offset,offset+size),size:body.length,revision:revision(page.body),versions:offset ? undefined : versions}
}

// Keeps every state of the page, the imported one included. Runs inside the caller's transaction.
export function editDoc(db,path,p,me,{route,text,revision:read,old,new:next,note},common) {
  const page = getPage(db,path,route)
  check(page && (common || p.pages?.person === me.person))
  check(common || me.thread === 'web:'+me.person || !p.pages.open.includes(route),'Every agent on the project can read this page, so only your person can change it')
  check(page.body.length <= editable,'This page is an archive and stays as it is')
  let body = text
  if (text === undefined) {
    check(old && next !== undefined,'Send old and new, or the whole text with its revision')
    const parts = page.body.split(old)
    check(parts.length === 2,parts.length < 2 ? 'The old passage is not on the page' : 'The old passage is there more than once. Send a longer one')
    body = parts.join(next)
  } else check(read === revision(page.body),'The page changed since you read it. Read it again')
  body = body.replaceAll('\r\n','\n')
  if (body === page.body) return {revision:revision(body)}
  check(body.length <= editable,'The page is too long')
  let html, meta
  try {
    const built = rebuildPage(JSON.parse(page.meta),body,path+'docs/',onBoard(db,path))
    const {slugs,links,body:_,...rest} = built
    ;({html,...meta} = rest)
    const index = JSON.parse(db.prepare('SELECT data FROM indexes WHERE path=?').get(path).data).filter(entry => entry.url !== route)
    db.prepare('UPDATE indexes SET data=? WHERE path=?').run(JSON.stringify(index.concat(JSON.parse(searchIndex({pages:[built]})))),path)
  } catch (e) { throw new Refused(e.message) }
  const last = db.prepare('SELECT n, body FROM versions WHERE path=? AND route=? ORDER BY n DESC').get(path,route)
  const save = db.prepare('INSERT INTO versions VALUES (?,?,?,?,?,?,?)')
  let n = last?.n ?? 0
  if (last?.body !== page.body) save.run(path,route,++n,null,null,'Imported',page.body)
  save.run(path,route,++n,Date.now(),JSON.stringify(me),note ?? null,body)
  db.prepare('UPDATE pages SET html=?, body=?, meta=? WHERE path=? AND route=?').run(html,body,JSON.stringify(meta),path,route)
  record(p,me,'edited docs',null,{title:meta.title,text:note})
  return {revision:revision(body),version:n}
}

if (import.meta.main) {
  const [path,dir,person,agent,thread] = process.argv.slice(2)
  if (path === 'check') {
    try { for (const page of compileDocs('/check/docs/',dir).pages) console.log(page.file,'·',page.label) }
    catch (e) { console.error(e.message); process.exitCode=1 }
    process.exit()
  }
  const db = new DatabaseSync(databaseFile())
  try { console.log('Imported', importDocs(db,path,dir,{person,agent,thread}), 'pages') }
  catch (e) { console.error('Import refused. Check project, labels, paths, links, private material and front matter.'); process.exitCode=1 }
  finally { db.close() }
}
