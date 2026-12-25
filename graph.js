export const state = i => i.decision ? 'Needs user' : i.stage==='Paused' ? 'Paused' : i.blockedBy.length?'Completion blocked':i.stage==='Open'?'Idle':i.stage
export const colors = {'Needs user':'#fbbf24','Completion blocked':'#f87171','In progress':'#f5f5f5',Idle:'#8a8a8a',Done:'#4ade80',Paused:'#b9a9d8',Review:'#b9a9d8'}

export function rebuildGraph(board) {
  const safe = s => s.replace(/[^\p{L}\p{N} ._-]/gu,' ')
  const repos = Object.keys(board.repos)
  const lines = ['flowchart LR']
  for (const [n,repo] of repos.entries()) {
    lines.push(`r${n}["Repo ${safe(repo)}"]`)
    for (const dep of board.repos[repo].needs) lines.push(`r${repos.indexOf(dep)} --> r${n}`)
  }
  for (const i of board.items) {
    lines.push(`t${i.id}["${safe(i.number || String(i.id))} · ${safe(i.title)} · ${state(i)}"]`)
    lines.push(`style t${i.id} stroke:${colors[state(i)] || '#888'},stroke-width:2px`)
    if (i.parent) lines.push(`t${i.parent} -.-> t${i.id}`)
    for (const id of i.blockers) lines.push(`t${id} --> t${i.id}`)
    for (const repo of new Set(i.scope.map(path=>path.split('/')[0]))) lines.push(`r${repos.indexOf(repo)} -.-> t${i.id}`)
  }
  const blocked = board.items.filter(i=>i.blockedBy.length).map(({id,title,blockedBy})=>({id,title,blockedBy}))
  return {mermaid:lines.join('\n'),blocked}
}
