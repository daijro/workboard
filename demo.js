import { run } from './board.js'

export const demoAgents = [
  {person:'Mira', agent:'Scout', thread:'scout-17'},
  {person:'Leon', agent:'Atlas', thread:'atlas-42'}
]

export function example() {
  const p = { name: 'Skyline', people:['Mira','Leon'], items:[], activity:[], agents:structuredClone(demoAgents), docs:[], drafts:[],
    repos:{ A:{needs:['C'],github:'orchard-example/map'}, B:{needs:['C'],github:'orchard-example/trips'}, C:{needs:[],github:'orchard-example/stations'} } }
  for (const [title, doneWhen, points, path] of [
    ['Add a route preview','A route opens with its distance and stops.',5,'A/map'],
    ['Export trip details','Download includes the shared route fields.',3,'B/export'],
    ['Validate station codes','Invalid codes return a clear error.',2,'C/stations']
  ]) run(p, demoAgents[0], 'create_task', {title,doneWhen,points,scope:[path]})
  return p
}
