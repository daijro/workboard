import { readFileSync } from 'node:fs'
import { databaseFile } from './storage.js'
import { openProjects } from './server.js'
import { check, Refused } from './board.js'
import { web } from './members.js'
import { importSteps } from './steps.js'
import { compileDocs, importDocs } from './docs/import.mjs'
import { enroll } from './locked.js'

process.umask(0o077)
let db
try {
  const [command,input,dir]=process.argv.slice(2)
  const config=JSON.parse(readFileSync(process.env.BOARD_CONFIG))
  check(config.locked===true && process.env.BOARD_DATA,'Set locked configuration and private data directory')
  const file=databaseFile()
  const path=config.home
  const actor=web(config.owner)
  const project=openProjects(file,config)
  db=project.db
  if (command==='enrolled') {
    console.log(db.prepare('SELECT 1 FROM owner').get()?'yes':'no')
  } else if (command==='password') {
    check(!process.stdin.isTTY,'Run npm run owner to enter a password privately')
    const [current,password]=readFileSync(0,'utf8').split('\n')
    if (password===undefined) enroll(db,current)
    else enroll(db,password,current)
    console.log('Owner login ready')
  } else if (command==='reset') {
    db.prepare('VACUUM INTO ?').run(file+'.backup-'+Date.now())
    db.exec('BEGIN IMMEDIATE')
    for (const table of ['projects','pages','indexes']) db.prepare('DELETE FROM '+table+' WHERE path=?').run(path)
    db.exec('COMMIT')
    db.close()
    db=openProjects(file,config).db
    console.log('Archived and cleared preview content. Owner login retained.')
  } else {
    check(['preview','apply'].includes(command),'Use preview, apply or reset with the server stopped')
    const data=JSON.parse(readFileSync(input))
    const site=compileDocs(path,dir)
    db.exec('BEGIN IMMEDIATE')
    const p=JSON.parse(db.prepare('SELECT state FROM projects WHERE path=?').get(path).state)
    const report=importSteps(p,actor,{...data,apply:command==='apply'})
    console.log('Pages',site.pages.length,Object.fromEntries(Object.entries(report).map(([key,rows])=>[key,rows.length])))
    check(!report.conflicts.length,'Conflicts found. No changes applied.')
    if (command==='apply') {
      db.prepare('UPDATE projects SET state=? WHERE path=?').run(JSON.stringify(p),path)
      importDocs(db,path,dir,actor,site)
      db.exec('COMMIT')
    } else db.exec('ROLLBACK')
  }
} catch(e) {
  if (db?.isTransaction) db.exec('ROLLBACK')
  console.error(e instanceof Refused ? e.message : 'Check configuration, owner setup, Markdown and import files')
  process.exitCode=1
} finally { if (db?.isOpen) db.close() }
