import { readFileSync } from 'node:fs'
import { compileDocs } from './docs/import.mjs'
import { importSteps } from './steps.js'
import { Refused } from './board.js'

const [file,dir,...names]=process.argv.slice(2)
try {
  const data=JSON.parse(readFileSync(file,'utf8'))
  const repos=Object.fromEntries(names.map(n=>[n,{needs:[]}]))
  const p={items:[],activity:[],repos,people:[]}
  const report=importSteps(p,{person:'Preview',thread:'web:Preview',agent:'Web'},{...data,apply:false})
  console.log(report.created.length,'steps in',new Set(data.steps.map(s=>s.phase)).size,'phases')
  const site=compileDocs('/preview/project/',dir)
  console.log(site.pages.length,'pages,',site.pages.reduce((n,page)=>n+page.slugs.size,0),'anchors')
} catch(e) {
  console.error(e instanceof Refused ? e.message : e.message.includes('unresolved link') ?
    'Unresolved Markdown page or anchor' : 'Check input files, JSON, page metadata and private material')
  process.exitCode=1
}
