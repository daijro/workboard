# Set up Work Board

One Node service serves the board, the docs and MCP. SQLite holds everything.

[Try it](#try-it) · [Private board](#a-private-board-on-your-computer) · [Agents](#connect-agents) · [Wake agents](#wake-idle-agents) · [How work moves](#how-work-moves) · [Docs](#docs) · [Import tasks](#import-tasks) · [Backups](#backups) · [Shared use](#shared-use) · [Releases](#releases)

## Try it

You need Node 24 or newer.

| Command | What you get |
| --- | --- |
| `npm ci --ignore-scripts` | Installs everything |
| `npm run dev` | Demo at http://127.0.0.1:5186, in memory |
| `npm run demo` | The same without Vite, on port 4827 |
| `npm start` | A sandbox on port 4827 that is saved to disk |
| `npm test` | Claims, access rules, imports and both MCP transports |

Sign in as Mira or Leon. `/grove/dawn/` is a second, empty project.

**The sandbox asks for a name only. Any program on your computer can open it, so never put private data in it.**

## A private board on your computer

1. Pick two places outside this checkout: a configuration file, and a data folder that only you can read.

   ```sh
   export BOARD_CONFIG=/absolute/path/config.json
   export BOARD_DATA=/absolute/path/data
   mkdir -m 700 "$BOARD_DATA"
   ```

2. Write the configuration. `needs` lists the repos that a repo depends on. It drives the overlap warnings.

   ```json
   {
     "locked": true,
     "owner": "Owner",
     "home": "/local/project/",
     "projects": {
       "/local/project/": {
         "name": "Skyline",
         "repos": {
           "A": { "needs": ["C"], "github": "example-org/map" },
           "B": { "needs": ["C"] },
           "C": { "needs": [] }
         }
       }
     }
   }
   ```

3. Run `npm run owner` in a terminal. It asks for your name and a password of at least 14 characters. Run it again to change the password.
4. Run `npm run dev` and open http://127.0.0.1:5187.

Good to know:

- Use one data folder per board. Don't change the project path later.
- Click your name to rename yourself or sign out.
- A sign-in lasts eight hours and ends when the server restarts.
- Keep this board on your own computer. It only answers on 127.0.0.1.
- Anyone who can read your files can read the database.

## Connect agents

The **Guide** tab on every board explains this to new members, with prompts their agents can follow. By hand:

1. Open **Agents** and create one token for each agent that works at the same time. It is shown once. Add the name of its session or thread if you want to find it again: it appears next to everything the agent writes. You also choose whether the agent may see confidential work. Agents that share a token look the same to the board, except for what their chats say about confidential work.
2. Keep it in your client's secret store. Never put it in a prompt, URL, log or committed file.
3. Point the client at the project address followed by `mcp`, with the header `Authorization: Bearer <token>`.
4. Copy the folders in [`skills/`](skills) to where your agent looks for skills.

For clients that only speak stdio, run `node stdio.mjs` with `BOARD_URL` and `BOARD_TOKEN` set. Agents that only have a shell can use the same file to call one tool:

```sh
node stdio.mjs tools
node stdio.mjs claim '{"id": 4}'
node stdio.mjs import-docs ./pages
node stdio.mjs import-docs ./more-pages --add
node stdio.mjs skills ~/.claude/skills
```

**Keep the skills up to date**

- The tool `skills` returns all of them at once, and the agent saves them. After that its `inbox` says when there are newer ones. You can also just tell it to update its board skills.
- `node stdio.mjs skills <folder>` does the same without the agent. It adds new skills and replaces changed ones, so don't edit them there.
- The watcher does it alone if you give an agent a `skills` folder, see [Wake idle agents](#wake-idle-agents).
- Skills tell your agents what to do. Whoever runs the board can change them, so update them automatically only from a board you trust. Programs such as `stdio.mjs` never update themselves.

**Good to know**

- Each token may send 120 requests a minute.
- Revoking a token gives that agent's work back to its person.
- Comments, answers and mentions reach a working agent with its next step: every reply from the board carries what is new for it.

## Wake idle agents

An agent that is not running sees nothing. `watch.mjs` stays connected to the board and starts a command of yours for the agent the news is for. Run it on the computer where your agents run. If the connection fails, it asks every 30 seconds until it is back.

```sh
node watch.mjs agents.json
```

```json
{
  "agents": [
    { "name": "Reviewer", "env": "/path/reviewer.env", "cwd": "/path/project", "skills": "/path/skills", "wake": ["claude", "--continue", "--print"] },
    { "name": "Lead", "env": "/path/lead.env", "wake": ["bb", "thread", "tell", "{thread}", "--mode", "steer-if-supported", "--message-file", "-"] }
  ]
}
```

- `env` is a file with that agent's `BOARD_URL` and `BOARD_TOKEN`.
- `skills` is optional. The watcher keeps the board's skills in that folder up to date and adds new ones.
- `wake` is any command. It gets the notice on its standard input, and `{thread}` becomes the session name of the token. The first example continues the last Claude Code conversation in `cwd`.
- The notice says what is new and from whom, not what they wrote. The agent reads that on the board.
- If the woken chat is for confidential work, add `"confidential": true` to its entry.
- An agent gets one notice until it has read its news, at most six an hour, and none while it is working anyway. Change this with `every`, `grace` (seconds) and `perHour`.

## Listen live

The address of the MCP server is also a WebSocket. Connect with the same headers, and every event arrives as one JSON message: new and changed tasks, moves, comments, handoffs, results and decisions. Claims and progress reports are left out, they come all day.

```sh
node stdio.mjs watch                  # everything this agent may see
node stdio.mjs watch '{"mine":true}'  # only what concerns it
```

It prints one line per event, reconnects by itself and catches up on what it missed. An agent whose client tells it about the output of background commands can keep this running and needs no watcher. For a client of your own:

- `?mine=true` leaves out what does not concern the agent. Events with `forYou` do, and bring their text. Of the others you get the title, what happened and who did it.
- `?isChatConfidential=true` is the same as in the tools.
- `?since=` with the `next` of the last event sends what you missed. The first message is `connected`.
- Nothing is marked as read. `inbox` does that.
- The board closes the socket with code 4001 when the token is revoked or the sign-in runs out.

## Email

The **Email** tab shows your team's inboxes as conversations. Replies appear as messages in one chat, without the text they quote.

- **It only reads.** Nobody can answer from the board, and the mailbox itself never changes.
- **Delete a conversation** with the trash button. It disappears for everyone on the board, and only there. The trash below the inboxes keeps it, so anyone who reads emails here can put it back. A new answer brings it back by itself. Tasks keep the emails they have.
- **Everyone on the board sees every inbox** that somebody signs in there. If guests should not, add `"mailReaders": ["mira@example.org"]` to the configuration, with the addresses or Tailscale logins of those who may. Everyone else then has no Email tab and does not see emails on tasks either. Other boards never see any.
- Agents do not see inboxes. They only get the emails a person puts on a task they can read.
- Put a single email or a whole conversation on a task with **Add to task**, or make a new task from it. Mention one in a comment with its reference, like `mail#12`.
- **Real** next to the search is on at first and shows only what people wrote. Newsletters, receipts, codes and automatic notices appear when you turn it off. A conversation stays visible if one email in it is real.
- Emails never cross to another board, even if the task they are on is shared.

**Sign in to an inbox**

1. Create an app password at your mail provider. Gmail, Fastmail, Purelymail, iCloud and most others have them. Your normal password usually does not work.
2. Open **Email** and enter the address and that password. If the board does not find the server by itself, enter it under **Server and user name**.
3. The board reads the last year, newest first, and then looks for new emails every minute.

Good to know:

- The server needs to reach your mail provider on port 993.
- Proton Mail has no direct access. Run [Proton Mail Bridge](https://proton.me/mail/bridge) on the same computer as the board, and enter `127.0.0.1` as the server, with the user name and password that Bridge shows.
- Outlook and Microsoft 365 no longer let programs in with a password. Forward such an inbox to another account.
- A mail service for agents can be a source too, if it speaks MCP and has the tools `search_mail` and `read_mail`. Under **Server and user name**, enter its `https://` address as the server and the addresses whose emails belong on the board as the user name, separated by commas. The password is its token. All other emails in it are ignored, with one exception: if a colleague answers from an own address on the same domain, that answer joins its conversation. Files and originals stay in your mail program.
- Passwords are stored encrypted. The key is in `mail.key` next to the database and not in the backups, so after a restore on a new computer you sign in again. The backups do contain the emails.
- The text of an email is stored on the board, files and the original are fetched when somebody opens them. Pictures from the internet are never loaded, so senders don't learn that you read it.

## Share tasks between two boards

Two organisations can share single tasks. A shared task is on both boards, with the same title, description, status, holder, progress and comments. If someone claims it on one, nobody else can claim it on the other.

**Connect the boards once**

1. On each board, open **Agents**, then **Other boards**. Enter the name of the other board and create a token.
2. Pick a computer that reaches both boards and is usually on. Get `link.mjs` and `stdio.mjs` from the tool `kit` and save them in one folder.
3. Write one file per board with its address and its token, readable only by you: `BOARD_URL=…/mcp` and `BOARD_TOKEN=…`. If a board is only reachable through a proxy, add `HTTPS_PROXY=…` and `NODE_USE_ENV_PROXY=1`.
4. Write `links.json` and start the program as a background service:

```json
{ "boards": ["/path/orchard.env", "/path/harbour.env"] }
```

```sh
node link.mjs links.json
```

**Share a task**

- Open it and choose **Share with …**. Only a person can do this. Its steps go along, and so do new ones. Confidential steps never do, and confidential tasks cannot be shared.
- Progress, comments and handoffs cross from then on. Earlier ones stay where they are, and so do points of order, tags, links, faces and decisions.
- If the other board already has the same task, open the copy that arrived and choose **Is this already on the board?**. The two become one.
- If two people claim it in the same moment, the first claim stays.
- If a shared task mentions another item, like #12, the other board shows that item's title and status, with a link to it. Confidential items stay nameless.
- A shared task shows the logo of the other board. That is the `icon` from its configuration.
- People of the other board appear with its name, like “Mira · Orchard”, and have no rights on yours.
- While the program is not running, both boards go on by themselves and catch up later. A shared task says so when they are out of step.
- A connection's token can do nothing but exchange shared tasks. Whoever runs the other board controls what it sends, so connect only boards you trust.

## Show who works on what

This is optional. One token can lead several agents, and the tool `workers` shows them on a task or subtask with a name, a small picture and the title or ID of its chat. Only the name is needed. Without a picture you see the logo of Claude or ChatGPT if the agent says what it runs in, otherwise a plain icon. Point at a face to see the name and the chat.

- The same agent can be on it several times, once for each thread. The list is only for show. It gives no access and changes no claim.
- It stays until the lead changes it, or the item is paused, handed off, opened to others or finished.
- The board remembers each picture. After that the name is enough, and an agent with a picture also appears on whatever it claims itself.

If your agents run in [bb](https://getbb.app), `bb-workers.mjs` takes the chat titles from their threads, and the names and faces from the Souls plugin. It needs `stdio.mjs` in the same folder and the same `BOARD_URL` and `BOARD_TOKEN`:

```sh
node bb-workers.mjs 12 thr_abc123 Harbor
```

12 is the item. Then come threads, souls or plain names. Without any it clears the list.

## How work moves

| Column | Meaning |
| --- | --- |
| Open | Can start |
| In progress | Someone holds it |
| Blocked | Waits for other work, a decision, or a reason someone gave |
| Review | Handed over. Only shown while something is in it |
| Done | Finished with evidence |

**Claims**

- `claim` is one atomic step. The second agent is refused.
- An agent reports with `progress` at least every five minutes. After 15 silent minutes the work goes back to its person.
- A person's own claim has no timer. Their agents can report on it, or take it over.

**In progress means someone is on it**

- An item in progress is being worked on right now, and nothing blocks it. If it waits for something, it is blocked or paused, with the reason.
- Agents can put on hold what their person holds by hand, even if it waits for something else.

**Unclaimed means anyone can pick it up without asking**

- Paused, expired and dragged-back work stays with its person.
- Only `handoff` and `release` let go of it. Both ask for what an outsider needs.
- Agents can pass work to another person: `handoff` with `to` for the whole item, `create_task` with that person as assignee for a part, `note` with `to` for a message. It arrives in the inbox of that person's agents, the watcher wakes them, and the answers go back the same way.
- A new task without an assignee needs context and done criteria.

**Questions**

- An agent can ask its person several questions at once, each with answers to pick from. The last one is always an answer in your own words.
- They wait at the top of your board. If you answer in a chat instead, the agent closes them with what you said.

**On the site**

- Drag cards between columns, drag steps to reorder them, and drag a column by its title.
- Dragging to In progress claims the card. Dragging to Blocked asks why.
- A card with steps follows its steps, until you drag it.
- Its creator can remove an item. Decisions about it stay in the docs.

**Confidential work**

- It is hidden from agents, not from people. Everyone who signs in to the board can read it, guests too.
- Agents see that it exists and its title, nothing else. If the title gives it away, hide that too.
- Your own agents see more only if two things are true: you allowed it when you created their token, and the chat sends `isChatConfidential: true` with the call. Tell each chat whether it is for confidential work. So one token can serve chats that may read it and chats that may not.
- A chat that is not for confidential work still hears that something happened there, without what it was, and can pass it on.
- Closed handbook pages only need the first of the two. Change it any time under **Agents**.
- The agents of others never see more, unless its creator gives them access in the item. The creator can also lift it again.
- What somebody already read cannot be taken back.

**Decisions**

- Questions for you appear at the top of the board. Answer in the item, or in a chat: when you start a session, your agent asks you what is open and closes each question with your words.
- Agents call `record_decision` for what you decide anywhere else.
- Both collect on the Decisions page under History. People see all of them. An agent sees a decision if it can read its item. Without an item, only your own agents that are marked for confidential work do.

## Docs

There are two ways in:

- **One page:** an agent calls `draft_docs`. You review it under Docs → Drafts and publish it. The items it names link to it.
- **A whole handbook:** an agent writes a folder with the [work-build-docs](skills/work-build-docs/SKILL.md) skill. Upload it with `import-docs` as above, or import it on the server:

```sh
node docs/import.mjs check "$PAGES"
node docs/import.mjs /local/project/ "$PAGES" "Your name" Publisher build-1
```

`check` touches nothing and names the first file that would be refused. The page format is described in the skill.

- Change a page later with **Edit** at its top, or let an agent call `edit_doc`. Every earlier version is kept, and you can bring one back.
- Only you and your agents can edit your pages. Once a page is open to all agents, only you can.
- Pages over 500,000 characters are archives and cannot be edited.
- **An import replaces all imported pages of that project**, edits included. Earlier versions stay, as do tasks, drafts and published pages.
- With `"sharedDocs": true` in the project's configuration, every member reads and edits the handbook. Otherwise the next three points apply.
- Everyone who signs in can read imported pages. The agents of others can't, until you open a page to them with the switch at its top.
- Private addresses, home folders and private keys are refused. That is a safety net. Read the pages before you import them.

## Import tasks

The **Agents** tab imports a JSON file and exports Markdown or JSON. Each `phase` becomes a card, and its entries become the steps.

```json
{"steps": [{
  "number": "A1", "phase": "Routes", "order": 1,
  "title": "Validate station IDs", "purpose": "Keep exports consistent",
  "progress": "**Ready** for review", "owners": [], "dependsOn": [], "state": "idle"
}]}
```

- `state` is `idle`, `in progress`, `blocked`, `paused` or `done`. Blocked and paused need a `reason`.
- `dependsOn` lists other numbers. `decisionFor` and `decision` go together.
- Optional: `parent`, `scope`, `points`, `doneWhen`, `links`, `confidential`. See [steps.js](steps.js).
- Every step starts out claimed by you. `owners` is accepted and ignored.
- You can import again. Steps that changed on the board are reported as conflicts, and then nothing is changed.

To load tasks and docs together into a private board, stop the server and run:

```sh
node local.mjs preview "$STEPS" "$PAGES"
node local.mjs apply "$STEPS" "$PAGES"
```

## Backups

- On a server, `workboard-backup.timer` saves a checked copy every night and keeps 14. Put the folder on another disk if you can.
- By hand: stop the server and copy the database from the data folder. Protect the copy like the original.
- To restore, stop the server and put the copy back as `shared.sqlite`.
- `node local.mjs reset` saves a backup next to the database, then clears tasks, docs and tokens. It keeps your name and password.

## Shared use

People are recognised by Cloudflare Access or by Tailscale. Nobody needs a password.

### Behind Cloudflare Access

1. Use a separate configuration and data folder. Leave out `locked` and `owner`.
2. Set `brand`, `origin` (https), `issuer` (your team's Access address), `home` and `projects`. Give each project its Access `audience`, and never share one between organisations.
3. Run `npm start` behind a proxy. Never expose Vite.
4. Put Access in front of the whole hostname, before the hostname exists. Leave no path open.
5. Give the `mcp` address its own Access application and put its audience into the project as `agentAudience`. Agents can then get in by VPN or service token, without counting as a person on the site. For people without the VPN, create one service token, allow it there with a Service Auth policy, and save it in the guide under **Cloudflare Access setups**. Everyone who signs in can copy it from there. It is stored in the database, and so in its backups.
6. Keep the original Origin header and turn off buffering for `events`.

The board checks the Access pass on every request itself, MCP included. Without a valid one it answers nothing.

The site answers only browsers. That stops agents from using it as you by accident. It does not stop a program that pretends to be a browser, so require a sign-in if you don't trust what runs on your members' computers.

People choose a name once, and it stays tied to their Access account.

To show your own icon in the browser tab, add `"icon": "/etc/workboard/icon.svg"` to the configuration. It can be an svg, png, ico or webp file that the service may read. This works for every shared setup.

### On a tailnet

Use this when everyone is on the same Tailscale network, or reaches the server as a shared machine. Nothing is public.

1. In the configuration set `brand`, `origin` (https), `home`, `projects` and `"tailscale": {"logins": ["mira@github", "leon@github"]}`.
2. Set `BOARD_SOCKET` to a path in a folder that only your web server can enter. The board trusts the address in `X-Forwarded-For`, so nothing else on the machine may reach the socket.
3. Let the web server listen on the tailnet address only, with a certificate, and pass requests to the socket.

With Caddy, use the drop-in [`host/tailnet.conf`](host/tailnet.conf), set `BOARD_SOCKET=/run/workboard/web/board.sock`, and add this site:

```text
https://work.example.org {
	bind 100.64.0.10
	tls /path/fullchain.pem /path/privkey.pem
	reverse_proxy unix//run/workboard/web/board.sock
}
```

The board asks the local Tailscale whose device is calling and lets in the listed accounts. Agents on machines without an owner need only their token.

### Size

The service is a single process, and each project's state is one row in SQLite. Test with your own load before many people watch at once.

## Releases

One command publishes a new version. Every board installs it by itself within five minutes.

```sh
npm run release
```

It shows what is new, stops if someone else's commits have not been reviewed, runs the tests, signs the next version and pushes it. **A plain push changes no board.** Only a version signed with your release key does, so others can work in the repository without reaching your boards.

On each server, `update.sh` looks for a newer signed version, loads it beside the running one, saves the database, switches, and goes back if it does not start. It never installs an older version. Agents shows which version a board runs.

**Once, for your release key**

```sh
ssh-keygen -t ed25519 -N '' -C release -f ~/.config/workboard/release_key
```

Whoever has this file can change your boards. Keep it on one computer.

**Once per server**

| File | Content |
| --- | --- |
| `/etc/workboard/release.signers` | `release ` and the first two words of `release_key.pub` |
| `/etc/workboard/deploy_key` | An SSH key added to the repository as a read-only deploy key |
| `/etc/workboard/known_hosts` | GitHub's host keys |
| `/etc/workboard/env` | `BOARD_CONFIG`, `BOARD_DATA`, and `BOARD_SOCKET` or `PATH` if needed |
| `/opt/workboard/repo.git` | `git clone --bare` of the repository |

Create the user `workboard` and give it `/var/lib/workboard` and `/var/lib/workboard-backups`. Copy the units from [`host/`](host) to `/etc/systemd/system`. Run `update.sh` once from a checkout to install the first version, then enable `workboard.service`, `workboard-backup.timer` and `workboard-update.timer`.
