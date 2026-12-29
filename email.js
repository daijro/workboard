// The Email tab: inboxes on the left, then conversations, then one of them as a chat. It only reads.
import { icon } from './icons.js'

const hues = [210,265,320,10,35,95,150,185]
const hue = text => hues[[...text.toLowerCase()].reduce((n,c) => (n*31+c.charCodeAt(0))%9973,7)%hues.length]
const day = at => new Date(at).toLocaleDateString('en-US',{month:'long',day:'numeric',year:'numeric'})
const clock = at => new Date(at).toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit'})
const short = at => day(at)===day(Date.now()) ? clock(at) : new Date(at).toLocaleDateString('en-US',{month:'short',day:'numeric'})
const size = n => n > 1e6 ? (n/1e6).toFixed(1)+' MB' : Math.max(1,Math.round(n/1000))+' KB'
const nameOf = who => who.name || who.address

export function emailTab({post,board,main,esc,all,toast}) {
  let account=0, search='', threads=[], more=false, open, chat, last, turn=0
  const $ = s => main.querySelector(s), key='mail-read'
  // What this browser has opened. Nobody else is told, and the mailbox does not change.
  const read = (() => { try { return JSON.parse(localStorage.getItem(key)) || {since:Date.now()} } catch { return {since:Date.now()} } })()
  const remember = () => { try { localStorage.setItem(key,JSON.stringify(Object.fromEntries(Object.entries(read).slice(-1500)))) } catch {} }
  // Only what people wrote, unless this browser was told otherwise.
  let real = (() => { try { return localStorage.getItem('mail-all')===null } catch { return true } })()
  const asked = () => ({...(account==='trash' ? {trash:true} : {...(account && {account}),...(real && {real})}),...(search && {search})})
  // Deleting is for everyone on the board, and only here.
  const bin = (gone,thread,cls='',word='') => `<button class="${cls}" data-do="talk-${gone?'restore':'trash'}" data-id="${esc(thread)}" ${gone?'title="Put it back"':'title="Delete it for everyone on this board. The mailbox keeps it"'} aria-label="${gone?'Put it back':'Delete the conversation'}">${icon(gone?'undo-2':'trash-2')}${word}</button>`
  const fresh = t => t.last > (read[t.thread] || read.since)
  const avatar = (who,cls='') => `<span class="avatar ${cls}" style="--hue:${hue(who.address)}" aria-hidden="true">${esc([...nameOf(who).replace(/^[^\p{L}\p{N}]+/u,'')][0]?.toUpperCase() || '?')}</span>`

  // An email is text from outside. It is escaped first, and only web addresses become links, which show where they lead.
  const text = value => esc(value).replace(/^ \* /gm,'• ').replace(/ ?\[(https?:\/\/[^[\]\s]+)\]|https?:\/\/[^[\]\s<>]+/g,(raw,labelled) => {
    let url=labelled || raw, rest=''
    while (!labelled && '.,;:!?)'.includes(url.at(-1))) { rest=url.at(-1)+rest; url=url.slice(0,-1) }
    const label=url.replace(/^https?:\/\/(www\.)?/,'')
    return `${labelled?'&nbsp;':''}<a href="${url}" title="${url}" target="_blank" rel="noopener noreferrer">${labelled?icon('external-link'):label.length>54?label.slice(0,52)+'…':label}</a>${rest}`
  })

  function rail() {
    const {accounts}=board().mail, one=(id,title,inner,state='')=>`<button data-do="inbox" data-id="${id}" title="${esc(title)}" aria-label="${esc(title)}" aria-pressed="${account===id}">${inner}${state && state!=='Reading'?'<i class="alarm"></i>':''}</button>`
    $('.rail').innerHTML=one(0,'All inboxes',`<span class="avatar plain">${icon('inbox')}</span>`)+(accounts.length?'<hr>':'')+
      all(accounts,a=>one(a.id,a.address+(a.state?' · '+a.state:''),avatar({name:a.address,address:a.address}),a.state))+
      `<button data-do="inbox-add" title="Sign in to an inbox" aria-label="Sign in to an inbox"><span class="avatar plain">${icon('plus')}</span></button>`+one('trash','Trash',`<span class="avatar plain">${icon('trash-2')}</span>`)
    const a=accounts.find(a=>a.id===account)
    $('.chats .title').innerHTML=`<b>${a?esc(a.address):account==='trash'?'Trash':'All inboxes'}</b>${a?.state?`<small class="${a.state==='Reading'?'':'warn'}">${a.state==='Reading'?'Reading the inbox…':esc(a.state)}</small>`:''}
      ${a?.person===board().me.person?`<button class="link" data-do="inbox-remove" data-id="${a.id}">Sign out</button>`:''}`
    $('.seek button').hidden=account==='trash'
  }
  function rows() {
    $('.list').innerHTML=all(threads,t=>`<div class="parcel"><button class="talk ${fresh(t)?'fresh':''}" data-do="talk" data-id="${esc(t.thread)}" aria-current="${t.thread===open}">
      ${avatar(t.from)}<span><span class="spread"><b>${esc(t.people.join(', '))}</b><time>${short(t.last)}</time></span>
      <span class="subject">${esc(t.subject)}${t.count>1?` <small>${t.count}</small>`:''}</span><small>${t.by?'Deleted by '+esc(t.by):esc(t.text.replace(/ ?\[https?:[^\]\s]*\]?/g,'')) || '&nbsp;'}</small></span></button>${bin(t.by,t.thread,'bin')}</div>`)+
      (more?`<button class="link" data-do="talk-more">Show older ones</button>`:'')+(threads.length?'':`<p>${account==='trash'?(search?'Nothing found':'The trash is empty'):(search?'Nothing found':board().mail.accounts.some(a=>a.state==='Reading')?'Reading the inbox…':'No emails')+(real?'. Turn off “Real” to see automatic ones too':'')}</p>`)
  }
  function conversation(keep) {
    const el=$('.chat'), at=$('.log')?.scrollTop, ours=new Set(board().mail.accounts.flatMap(a=>a.own))
    $('#mail').dataset.open=Boolean(chat)
    if (!chat) return el.innerHTML='<p class="hollow">Pick a conversation</p>'
    const people=[...new Map(chat.mails.flatMap(m=>[m.from,...m.to,...m.cc]).map(w=>[w.address.toLowerCase(),w])).values()]
    let before
    el.innerHTML=`<div class="chathead"><button class="link back" data-do="talk-close" aria-label="Back to the conversations">${icon('chevron-left')}</button>
      <div><h2>${esc(chat.subject)}</h2><small title="${esc(people.map(w=>w.address).join('\n'))}">${esc(people.slice(0,6).map(nameOf).join(', '))}${people.length>6?` and ${people.length-6} more`:''}</small></div>
      <button data-do="mail-task" data-id="${chat.mails.at(-1).id}/all">${icon('list-plus')}Add to task</button>${bin(chat.trashed,chat.thread,chat.trashed?'':'sole',chat.trashed?'Restore':'')}</div>
      <div class="log">${all(chat.mails,m=>{
        const turnOf=before && day(before.at)===day(m.at), same=turnOf && before.from.address===m.from.address && m.at-before.at < 600000
        before=m
        return `${turnOf?'':`<div class="day"><span>${day(m.at)}</span></div>`}<article class="mail ${same?'same':''}" id="mail-${m.id}">
          ${same?`<time>${clock(m.at)}</time>`:avatar(m.from)}<div>${same?'':`<header><b title="${esc(m.from.address)}">${esc(nameOf(m.from))}</b>${ours.has(m.from.address.toLowerCase())?'<span class="badge">us</span>':''}<time title="${esc(day(m.at))}">${clock(m.at)}</time></header>`}
          <div class="words">${m.text?text(m.text):'<i>This email has no text.</i>'}</div>
          ${m.quoted?`<details><summary title="Show what it quotes" aria-label="Show what it quotes">•••</summary><div class="words">${text(m.quoted)}</div></details>`:''}
          ${m.files.length?`<div class="files">${all(m.files,(f,n)=>f.open?`<a href="mail-${m.id}-${n}" download>${icon('paperclip')}${esc(f.name)} <small>${size(f.size)}</small></a>`:`<span title="Open it in your mail program">${icon('paperclip')}${esc(f.name)}</span>`)}</div>`:''}</div>
          <div class="tools"><button data-do="mail-task" data-id="${m.id}" title="Add to a task" aria-label="Add to a task">${icon('list-plus')}</button><button data-do="mail-copy" data-id="${m.id}" title="Copy a reference for comments" aria-label="Copy a reference for comments">${icon('link-2')}</button>${m.original?`<a href="mail-${m.id}" target="_blank" rel="noopener" title="Open the original" aria-label="Open the original">${icon('external-link')}</a>`:''}</div></article>`
      })}</div><p class="sealed">${icon('lock')}Read only. Nobody can answer from here.</p>`
    const log=$('.log')
    log.scrollTop=keep ? at : log.scrollHeight
  }
  async function load(keep) {
    const mine=++turn
    try {
      const got=await post('mail_threads',asked())
      // Whoever had opened older ones too keeps them.
      while (keep && got.more && got.threads.length<threads.length) {
        const older=await post('mail_threads',{...asked(),before:got.threads.at(-1).last})
        got.threads.push(...older.threads)
        got.more=older.more
      }
      if (mine!==turn || !$('#mail')) return
      threads=got.threads
      more=got.more
      rows()
      if (!open || !keep) return
      const now=await post('mail_thread',{thread:open}).catch(()=>undefined)
      if (mine!==turn || !$('#mail') || JSON.stringify(now)===JSON.stringify(chat)) return
      chat=now
      conversation(true)
    } catch(e) { toast(e.message) }
  }
  async function talk(args,at) {
    try {
      chat=await post('mail_thread',args)
      open=chat.thread
      delete read[open]
      read[open]=chat.mails.at(-1).at
      remember()
      if (!$('#mail')) return
      rows()
      conversation()
      const mail=at && $('#mail-'+at)
      if (mail) { mail.scrollIntoView({block:'center'}); mail.classList.add('found') }
    } catch(e) { toast(e.message) }
  }
  // The edge of the list can be dragged, or moved with the arrow keys. This browser remembers it.
  function grip() {
    const el=$('.grip'), list=$('.chats'), set=w=>{ $('#mail').style.setProperty('--list',w ? w+'px' : ''); el.setAttribute('aria-valuenow',list.offsetWidth) }
    const keep=()=>{ try { localStorage.setItem('mail-list',list.offsetWidth) } catch {} }
    try { set(Number(localStorage.getItem('mail-list'))) } catch {}
    el.onpointerdown=e=>el.setPointerCapture(e.pointerId)
    el.onpointermove=e=>{ if (el.hasPointerCapture(e.pointerId)) set(e.clientX-list.getBoundingClientRect().left) }
    el.onlostpointercapture=keep
    el.onkeydown=e=>{ const by={ArrowLeft:-20,ArrowRight:20}[e.key]; if (by) { e.preventDefault(); set(list.offsetWidth+by); keep() } }
    el.ondblclick=()=>{ set(0); try { localStorage.removeItem('mail-list') } catch {} }
  }
  const signIn = again => `<form data-action="mail_add"><label>Email address<input name="address" type="email" required autocomplete="off" value="${esc(again || '')}"></label>
    <label>App password<input name="password" type="password" required autocomplete="new-password"></label>
    <details><summary>Server and user name</summary><p>Only if the board does not find them by itself.</p><label>IMAP server<input name="host" autocomplete="off" placeholder="imap.example.org"></label><label>User name<input name="user" autocomplete="off"></label></details>
    <button>${icon('log-in')}Sign in</button></form>`

  return {
    page() {
      if (!board().mail.accounts.length) {
        open=chat=undefined
        if (!$('.welcome')) main.innerHTML=`<div class="reading welcome"><h1>Email</h1><p>Read your team’s inboxes here as conversations, and put emails on tasks. Everyone on this board sees the inboxes you sign in to. Nobody can write from here, and the mailbox itself never changes.</p>${signIn()}</div>`
        return
      }
      const first=!$('#mail')
      if (first) {
        main.innerHTML=`<div id="mail"><div class="rail" role="navigation" aria-label="Inboxes"></div><section class="chats" aria-label="Conversations"><div class="title"></div><div class="seek"><input type="search" placeholder="Search" aria-label="Search emails" value="${esc(search)}"><button data-do="inbox-real" aria-pressed="${real}" title="Only emails that people wrote. Leaves out newsletters, receipts, codes and automatic notices">${icon('filter')}Real</button></div><div class="list"></div><div class="grip" role="separator" tabindex="0" aria-orientation="vertical" aria-label="Width of the list" title="Drag to resize. Double-click for the normal width"></div></section><section class="chat" aria-label="Conversation"></section></div>`
        let wait
        $('.chats input').oninput=e=>{ search=e.target.value.trim(); clearTimeout(wait); wait=setTimeout(load,250) }
        grip()
        rows()
        conversation()
      }
      if (account && account!=='trash' && !board().mail.accounts.some(a=>a.id===account)) account=0
      rail()
      const now=JSON.stringify([board().mail.last,board().mail.moved,board().mail.accounts.length])
      if (first || now!==last) load(true)
      last=now
    },
    signIn,
    show:id=>talk({id},id),
    subject:id=>chat?.mails.some(m=>m.id===id) ? chat.subject : '',
    async click(cmd,key) {
      if (cmd==='inbox') { account=key==='trash' ? key : Number(key); open=chat=undefined; rail(); conversation(); return load() }
      if (cmd==='inbox-real') {
        real=!real
        try { real ? localStorage.removeItem('mail-all') : localStorage.setItem('mail-all','yes') } catch {}
        $('.seek button').setAttribute('aria-pressed',real)
        return load()
      }
      if (cmd==='talk-trash' || cmd==='talk-restore') {
        const back=cmd==='talk-restore', {top}=open===key ? chat : threads.find(t=>t.thread===key)
        await post('mail_trash',{thread:key,top,back})
        if (open===key) { open=chat=undefined; conversation() }
        await load(true)
        return toast(back ? 'Back in the inbox' : 'Moved to the trash. The mailbox keeps it')
      }
      if (cmd==='talk') return talk({thread:key})
      if (cmd==='talk-close') { open=chat=undefined; rows(); return conversation() }
      if (cmd==='talk-more') {
        const got=await post('mail_threads',{...asked(),before:threads.at(-1).last})
        threads=[...threads,...got.threads]
        more=got.more
        return rows()
      }
    }
  }
}
