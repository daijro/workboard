import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'
import { check } from './board.js'

function derive(password,salt) {
  return scryptSync(password,salt,32,{N:131072,r:8,p:1,maxmem:160*1024*1024})
}

function verify(row,password) {
  return row && typeof password==='string' && password.length<=256 &&
    timingSafeEqual(row.verifier,derive(password,row.salt))
}

export function enroll(db,password,current) {
  check(typeof password === 'string' && password.length >= 14 && password.length <= 256,'Use 14–256 characters')
  const salt=randomBytes(16)
  const row=db.prepare('SELECT salt,verifier FROM owner WHERE id=1').get()
  if (row) {
    check(verify(row,current),'Owner password already set. Check the current password.')
    const result=db.prepare('UPDATE owner SET salt=?,verifier=? WHERE id=1 AND salt=?').run(salt,derive(password,salt),row.salt)
    check(result.changes===1,'Password changed concurrently. Try again.')
  } else db.prepare('INSERT INTO owner VALUES (1,?,?)').run(salt,derive(password,salt))
}

export function lockedLogin(db) {
  let session, salt, until, attempts=0, windowEnd=0
  return {
    login(password) {
      const now=Date.now()
      if (now>=windowEnd) { attempts=0; windowEnd=now+60000 }
      check(++attempts<=6,'Try again in a minute')
      const row=db.prepare('SELECT salt,verifier FROM owner WHERE id=1').get()
      check(verify(row,password),'Sign-in failed')
      salt=row.salt
      session=randomBytes(32).toString('base64url')
      until=now+8*3600000
      return session
    },
    valid(value) {return !!session && value===session && Date.now()<until && !!db.prepare('SELECT 1 FROM owner WHERE salt=?').get(salt)},
    logout(value) {if (value===session) session=undefined}
  }
}
