import { mkdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

export function databaseFile() {
  const dir = process.env.BOARD_DATA || join(process.env.XDG_DATA_HOME || join(homedir(),'.local/share'),'work-board')
  mkdirSync(dir,{recursive:true,mode:0o700})
  return join(dir,process.env.BOARD_CONFIG ? 'shared.sqlite' : 'local.sqlite')
}
