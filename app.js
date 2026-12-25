const events = new EventSource('events')
const status = document.querySelector('#status')
events.onerror = () => status.textContent = 'Reconnecting'
events.onmessage = event => {
  status.textContent = 'Live'
  const p = JSON.parse(event.data)
  const main = document.querySelector('main')
  main.replaceChildren()
  for (const item of p.items) {
    const row = document.createElement('p')
    row.textContent = [item.title,item.stage,item.owner?.person,item.owner?.thread,
      ...item.warnings.map(w => 'Overlap on '+w.paths.join(', ')),
      ...p.activity.filter(a => a.id===item.id && a.next).map(a => 'Next: '+a.next)].filter(Boolean).join(' · ')
    main.append(row)
  }
}
