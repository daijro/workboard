import { readFileSync } from 'node:fs'
import { serve } from './server.js'
import { databaseFile } from './storage.js'

process.umask(0o077)
const config = process.env.BOARD_CONFIG
const shared = config && JSON.parse(readFileSync(config))
if (config && (!shared?.locked || !process.env.BOARD_DATA)) throw Error('Private preview requires locked mode and BOARD_DATA')
export default {
  appType:'custom',publicDir:false,envDir:false,
  optimizeDeps:{noDiscovery:true},
  server:{host:'127.0.0.1',port:shared?5187:5186,strictPort:true,cors:false,
    hmr:false,ws:false,watch:null,fs:{strict:true,allow:[process.cwd()]}},
  plugins:[{
    name:'work-board',
    configureServer(vite) {
      serve({vite,shared,file:shared?databaseFile():':memory:'})
    }
  }]
}
