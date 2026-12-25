import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'
import { check } from './board.js'

function derive(password,salt) {
  return scryptSync(password,salt,32,{N:131072,r:8,p:1,maxmem:160*1024*1024})
}

export function enroll(db,password) {
  check(typeof password === 'string' && password.length >= 14 && password.length <= 256,'Use 14–256 characters')
  const salt=randomBytes(16)
  db.prepare('INSERT INTO owner VALUES (1,?,?)').run(salt,derive(password,salt))
}

export function lockedLogin(db) {
  let session, until, attempts=0, windowEnd=0
  return {
    login(password) {
      const now=Date.now()
      if (now>=windowEnd) { attempts=0; windowEnd=now+60000 }
      check(++attempts<=6,'Try again in a minute')
      const row=db.prepare('SELECT salt,verifier FROM owner WHERE id=1').get()
      check(row && typeof password==='string' && password.length<=256 &&
        timingSafeEqual(row.verifier,derive(password,row.salt)),'Sign-in failed')
      session=randomBytes(32).toString('base64url')
      until=now+8*3600000
      return session
    },
    valid(value) {return !!session && value===session && Date.now()<until},
    logout(value) {if (value===session) session=undefined}
  }
}
