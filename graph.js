export const stages = ['Open','In progress','Blocked','Review','Done']
export const lane = i => ['In progress','Review','Done'].includes(i.stage) ? i.stage :
  ['Paused','Blocked'].includes(i.stage) || i.blockedBy.length ? 'Blocked' : 'Open'
export const state = i => i.decision ? 'Needs user' : i.stage==='Paused' ? i.stage : lane(i)
export const colors = {'Needs user':'#fbbf24',Blocked:'#f87171','In progress':'#7db4ff',Open:'#8a8a8a',Done:'#4ade80',Paused:'#b9a9d8',Review:'#b9a9d8'}

// blockedBy lists pauses, blocks and decisions as phrases, and open prerequisites by title.
const held = /^(?:Blocked|Paused) · |^Decision from /
export const prerequisites = list => list.filter(b=>!held.test(b))
export function waiting(list) {
  const titles = prerequisites(list)
  return list.filter(b=>held.test(b)).map(b=>b.replace(' · ',': ').replace(/^Decision/,'Needs a decision').replace(/\.$/,''))
    .concat(titles.length ? 'Waiting on '+titles.join(', ') : []).join('. ')
}

export function rebuildGraph(board) {
  const safe = s => s.replace(/[^\p{L}\p{N} ._-]/gu,' ')
  const used = new Set(board.items.flatMap(i=>i.scope.map(path=>path.split('/')[0])))
  for (const repo of used) for (const dep of board.repos[repo].needs) used.add(dep)
  const repos = Object.keys(board.repos).filter(repo=>used.has(repo))
  const lines = ['flowchart LR']
  for (const [n,repo] of repos.entries()) {
    lines.push(`r${n}["Repo ${safe(repo)}"]`)
    for (const dep of board.repos[repo].needs) lines.push(`r${repos.indexOf(dep)} --> r${n}`)
  }
  const node = i => {
    const steps = board.items.filter(c=>c.parent===i.id)
    if (steps.length) {
      lines.push(`subgraph t${i.id}["${safe(i.title)}"]`)
      steps.forEach(node)
      lines.push('end')
    } else lines.push(`t${i.id}["${i.number ? safe(i.number)+' · ' : ''}${safe(i.title)} · ${state(i)}"]`,
      `style t${i.id} stroke:${colors[state(i)]},stroke-width:2px`)
  }
  const ids = new Set(board.items.map(i=>i.id))
  board.items.filter(i=>!ids.has(i.parent)).forEach(node)
  for (const i of board.items) {
    for (const id of i.blockers) lines.push(`t${id} --> t${i.id}`)
    for (const repo of new Set(i.scope.map(path=>path.split('/')[0]))) lines.push(`r${repos.indexOf(repo)} -.-> t${i.id}`)
  }
  const blocked = board.items.filter(i=>i.blockedBy.length).map(({id,title,blockedBy})=>({id,title,blockedBy}))
  return {mermaid:lines.join('\n'),blocked}
}
