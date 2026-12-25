import { databaseFile } from '../storage.js'
import { DatabaseSync } from 'node:sqlite'
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { buildSite, searchIndex } from './render.mjs'
import { check, record } from '../board.js'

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
  const site = buildSite(files,{base:path+'docs/'})
  check(new Set(site.pages.map(p=>p.route)).size === site.pages.length && !site.pages.some(p=>p.route===path+'docs/search.json'),'Duplicate or reserved route')
  return site
}

export function importDocs(db,path,dir,actor,site=compileDocs(path,dir)) {
  check(db.prepare('SELECT 1 FROM projects WHERE path=?').get(path),'Unknown project')
  check([actor.person,actor.agent,actor.thread].every(s => typeof s === 'string' && /^[\w .:-]{1,80}$/.test(s)), 'Supply person, agent and thread labels')
  const index = searchIndex(site)
  const own = !db.isTransaction
  if (own) db.exec('BEGIN IMMEDIATE')
  try {
    const p = JSON.parse(db.prepare('SELECT state FROM projects WHERE path=?').get(path).state)
    db.prepare('DELETE FROM pages WHERE path=?').run(path)
    const insert = db.prepare('INSERT INTO pages VALUES (?,?,?,?,?)')
    for (const {html,body,slugs,links,...meta} of site.pages) {
      insert.run(path,meta.route,JSON.stringify(meta),html,body)
    }
    db.prepare('INSERT OR REPLACE INTO indexes VALUES (?,?)').run(path,index)
    // Pages start closed to everyone but this person. What they opened before stays open.
    p.pages = {person:actor.person,open:p.pages?.person === actor.person ? p.pages.open : []}
    record(p,actor,'imported '+site.pages.length+' docs pages')
    db.prepare('UPDATE projects SET state=? WHERE path=?').run(JSON.stringify(p),path)
    if (own) db.exec('COMMIT')
  } catch(e) {
    if (own) db.exec('ROLLBACK')
    throw e
  }
  return site.pages.length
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
