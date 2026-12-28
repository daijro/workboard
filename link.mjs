// Keeps the shared tasks of two boards in step. Runs on a computer that can reach both of them.
// node link.mjs links.json   See SETUP.md, "Share tasks between two boards".
import { spawn } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { parseEnv } from 'node:util'

const settings = JSON.parse(readFileSync(process.argv[2])), every = settings.every ?? 15
const log = text => console.log(new Date().toISOString(),text)

function exchange(file,params) {
  return new Promise((resolve,reject) => {
    const child = spawn(process.execPath,[fileURLToPath(new URL('stdio.mjs',import.meta.url))],{env:{...process.env,...parseEnv(readFileSync(file,'utf8'))},stdio:['pipe','pipe','inherit']})
    let out = ''
    child.stdout.on('data',d => out += d)
    child.on('error',reject)
    child.on('close',() => {
      try {
        const {result,error} = JSON.parse(out)
        if (error) throw Error(error.message)
        resolve(result)
      } catch (e) { reject(Error(file+': '+(out ? e.message : 'no answer'))) }
    })
    child.stdin.on('error',() => {}).end(JSON.stringify({jsonrpc:'2.0',id:1,method:'exchange',params})+'\n')
  })
}

// What one board answers is the message for the other. If something goes wrong, the next round starts afresh.
let message = {}, problem = ''
for (;;) {
  try {
    for (const file of settings.boards) message = await exchange(file,message)
    if (problem !== undefined) log('In step')
    problem = undefined
  } catch (e) {
    if (problem !== e.message) log(e.message)
    problem = e.message
    message = {}
  }
  await new Promise(resolve => setTimeout(resolve,every * 1000))
}
