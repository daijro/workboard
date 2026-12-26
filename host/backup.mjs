// One consistent, checked copy of the database into the given folder. Keeps the last 14.
import { DatabaseSync } from 'node:sqlite'
import { existsSync, readdirSync, renameSync, rmSync } from 'node:fs'
import { join } from 'node:path'

const [dir] = process.argv.slice(2), source = join(process.env.BOARD_DATA,'shared.sqlite'), part = join(dir,'part')
if (!existsSync(source)) {
  console.log('No database yet')
  process.exit()
}
rmSync(part,{force:true})
new DatabaseSync(source,{readOnly:true}).prepare('VACUUM INTO ?').run(part)
const copy = new DatabaseSync(part,{readOnly:true})
const state = copy.prepare('PRAGMA integrity_check').get().integrity_check
if (state !== 'ok') throw Error('The copy is damaged: '+state)
const items = copy.prepare('SELECT state FROM projects').all().reduce((n,row) => n + JSON.parse(row.state).items.length,0)
copy.close()
const name = 'workboard-'+new Date().toISOString().slice(0,19).replaceAll(':','')+'.sqlite'
renameSync(part,join(dir,name))
for (const old of readdirSync(dir).filter(file => /^workboard-.*\.sqlite$/.test(file)).sort().slice(0,-14)) rmSync(join(dir,old))
console.log('Saved',name,'with',items,'items')
