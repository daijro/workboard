import { run } from './board.js'

export const demoAgents = [
  {person:'Mira', agent:'Scout', thread:'scout-17'},
  {person:'Leon', agent:'Atlas', thread:'atlas-42'}
]

export function example() {
  const p = { name: 'Skyline', people:['Mira','Leon'], items:[], activity:[], agents:structuredClone(demoAgents), docs:[], drafts:[],
    repos:{ A:{needs:['C'],github:'orchard-example/map'}, B:{needs:['C'],github:'orchard-example/trips'}, C:{needs:[],github:'orchard-example/stations'} } }
  for (const [title, doneWhen, points, path, tag, context] of [
    ['Add a route preview','A route opens with its distance and stops.',5,'A/map','Map','Draw the selected route before a rider saves a trip. Reuse the stop order from C.'],
    ['Export trip details','Download includes the shared route fields.',3,'B/export','Export','Use the same station IDs as the route preview. Keep the first row as column names.'],
    ['Validate station codes','Invalid codes return a clear error.',2,'C/stations','Data','Check both missing codes and malformed station IDs.'],
    ['Unify stop labels','Map and export use the same labels.',5,'C/labels','Data','Keep the original names for display.'],
    ['Normalize whitespace','Both ends are trimmed.',2,'C/labels/trim','Data','Preserve spaces within names.'],
    ['Keep accented names','Round trip preserves accents.',3,'C/labels/text','Data','Cover imported names as well as manual entries.'],
    ['Review transfer times','Journeys include walking time.',3,'B/times','Routing','Verify transfers between platforms.'],
    ['Publish station index','Only verified stations are listed.',3,'C/index','Data','Wait for the station validator.'],
    ['Add a distance legend','Every map has a unit label.',1,'A/legend','Map','Display kilometres on the overview map.']
  ]) run(p, demoAgents[0], 'create_task', {title,doneWhen,points,scope:[path],context,tags:[tag],
    ...(['Normalize whitespace','Keep accented names'].includes(title) ? {parent:4} : {})})
  const [a,b] = demoAgents
  run(p,a,'edit_task',{id:1,issues:['A#17']})
  run(p,a,'edit_task',{id:4,assignees:['Mira','Leon']})
  run(p,a,'edit_task',{id:8,blockers:[3],assignees:['Leon']})
  run(p,a,'claim',{id:9})
  run(p,a,'finish',{id:9,tested:'Checked the overview at two zoom levels.'})
  run(p,b,'claim',{id:7})
  run(p,b,'handoff',{id:7,done:'Added platform walking time.',left:'Check overnight transfers.',tested:'Three daytime journeys passed.',risks:'A midnight crossing may reset the day.',branchOrPR:'transfer-times',next:'Check the last service against the first departure.'})
  run(p,b,'claim',{id:5})
  run(p,b,'progress',{id:5,text:'Checking imported names for trailing spaces.'})
  p.docs.push({author:a,at:Date.now(),background:'Skyline helps riders plan and export a trip.',
    repositories:'A renders the map. B builds the trip export. C owns station data.',
    connections:'Both clients depend on C. Coordinate schema changes before updating consumers.',
    decisions:'Use stable station IDs. Localized labels can change without changing a route.',
    preferences:'Keep distances in metres until display. Preserve the original stop order.',
    verification:'Compare one route on the map and in the export. Check IDs and order.',
    next:'Start with an available checklist item. Read its latest progress before claiming.'})
  return p
}
