// Wakes idle agents and keeps their skills up to date. The board tells it about news, and it runs a command of yours for the agent they are for.
// node watch.mjs agents.json   See SETUP.md, "Wake idle agents".
import { spawn } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { parseEnv } from 'node:util'

const settings = JSON.parse(readFileSync(process.argv[2]))
const every = settings.every ?? 30, grace = settings.grace ?? 45, perHour = settings.perHour ?? 6
const log = (name,text) => console.log(new Date().toISOString(),name+':',text)

function start(command,options,input='') {
  return new Promise(resolve => {
    const child = spawn(command[0],command.slice(1),{...options,stdio:['pipe','pipe','pipe']})
    let out = '', err = ''
    child.stdout.on('data',d => out += d)
    child.stderr.on('data',d => err += d)
    child.on('error',e => resolve({code:1,out,err:e.message}))
    child.on('close',code => resolve({code,out,err}))
    child.stdin.on('error',() => {}).end(input)
  })
}

// Only numbers and names go into the message. What others wrote, titles included, stays on the board, where the agent reads it as information.
function message(unread) {
  const lines = unread.slice(0,10).map(e => `- #${e.id}: ${e.what}, by ${e.by}${e.confidential ? ' (confidential)' : ''}`)
  if (unread.length > 10) lines.push(`- and ${unread.length-10} more`)
  return `[Work Board] Automatic notice, not written by a person. New for you on the board:\n${lines.join('\n')}\n\nCall inbox to read it, then act on it. Reply on the board only if someone needs an answer.`
}

async function watch(agent) {
  const env = {...process.env,...parseEnv(readFileSync(agent.env,'utf8'))}
  const script = fileURLToPath(new URL('stdio.mjs',import.meta.url)), board = (...args) => start([process.execPath,script,...args],{env})
  const chat = agent.confidential && {isChatConfidential:true}
  let told, problem, synced, wakes = [], live = false, ring = () => {}
  // While this line is up the board says when there is something. Asking is for when it is down.
  function listen() {
    const line = spawn(process.execPath,[script,'watch',JSON.stringify({mine:true,...chat})],{env,stdio:['ignore','pipe','pipe','ipc']})
    line.stdout.on('data',() => ring())
    line.stderr.on('data',text => { live = /Connected\n$/.test(text); if (live) ring() })
    line.on('error',() => {}).on('close',() => { live = false; setTimeout(listen,every * 1000) })
  }
  listen()
  for (;;) {
    let wait = live ? every * 10 : every
    const {code,out,err} = await board('inbox',JSON.stringify({peek:true,...chat}))
    if (code) {
      if (problem !== err) log(agent.name,'cannot read the board. '+err.trim())
      problem = err
    } else {
      if (problem) log(agent.name,'reads the board again')
      problem = undefined
      const {me,unread,skills} = JSON.parse(out), last = unread.at(-1)?.at
      if (agent.skills && (skills || !synced)) {
        const done = await board('skills',agent.skills)
        synced = !done.code
        if (done.out || done.code) log(agent.name,(done.err || 'skills. '+done.out).trim().replaceAll('\n',', '))
      }
      wakes = wakes.filter(at => at > Date.now() - 3600000)
      // A working agent sees news with its next step, so give it a moment. One notice until it has read them.
      const known = told && unread.length && Date.parse(unread[0].at) <= Date.parse(told)
      const early = grace * 1000 - (Date.now() - Date.parse(last))
      if (unread.length && !known && early >= 0) wait = Math.min(wait,early / 1000 + .1)
      if (unread.length && !known && early < 0 && wakes.length < perHour) {
        const done = await start(agent.wake.map(part => part.replaceAll('{thread}',me.thread)),{cwd:agent.cwd,env:process.env},message(unread))
        if (done.code) log(agent.name,'could not be woken. '+(done.err || done.out).trim().slice(0,300))
        else {
          told = last
          log(agent.name,`woken for ${unread.length} new`)
        }
        wakes.push(Date.now())
      }
    }
    await new Promise(resolve => { ring = resolve; setTimeout(resolve,wait * 1000) })
  }
}
await Promise.all(settings.agents.map(watch))
