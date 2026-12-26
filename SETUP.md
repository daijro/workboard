# Set up Work Board

One Node service serves the board, the docs and MCP. SQLite holds everything.

[Try it](#try-it) · [Private board](#a-private-board-on-your-computer) · [Agents](#connect-agents) · [How work moves](#how-work-moves) · [Docs](#docs) · [Import tasks](#import-tasks) · [Backups](#backups) · [Shared use](#shared-use)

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

1. Open **Agents** and create one token per thread. It is shown once.
2. Keep it in your client's secret store. Never put it in a prompt, URL, log or committed file.
3. Point the client at the project address followed by `mcp`, with the header `Authorization: Bearer <token>`.
4. Copy the folders in [`skills/`](skills) to where your agent looks for skills.

For clients that only speak stdio, run `node stdio.mjs` with `BOARD_URL` and `BOARD_TOKEN` set. Agents that only have a shell can use the same file to call one tool:

```sh
node stdio.mjs tools
node stdio.mjs claim '{"id": 4}'
```

- Each thread may send 120 requests a minute.
- Revoking a token gives the thread's work back to its person.
- Agents don't get push messages. The skills make them read `context` at every progress report.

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

**Unclaimed means anyone can pick it up without asking**

- Paused, expired and dragged-back work stays with its person.
- Only `handoff` and `release` let go of it. Both ask for what an outsider needs.
- A new task without an assignee needs context and done criteria.

**On the site**

- Drag cards between columns, drag steps to reorder them, and drag a column by its title.
- Dragging to In progress claims the card. Dragging to Blocked asks why.
- A card with steps follows its steps, until you drag it.
- Its creator can remove an item. Decisions about it stay in the docs.

**Confidential work**

- Others see that it exists and its title, nothing else. If the title gives it away, hide that too. This holds on the site, in search, the graph, exports and MCP.
- Its creator decides on the site which person or thread may read it, and can lift it again.
- What somebody already read cannot be taken back.

**Decisions**

- Questions for you appear at the top of the board. Answer in the item, or tell your agent in chat and it closes the question with your words.
- Agents call `record_decision` for what you decide anywhere else.
- Both collect on the Decisions page under History. A decision is visible to whoever can read its item. Without an item, only you and your agents see it.

## Docs

There are two ways in:

- **One page:** an agent calls `draft_docs`. You review it under Docs → Drafts and publish it. The items it names link to it.
- **A whole handbook:** an agent writes a folder with the [work-build-docs](skills/work-build-docs/SKILL.md) skill, and you import it.

```sh
node docs/import.mjs check "$PAGES"
node docs/import.mjs /local/project/ "$PAGES" "Your name" Publisher build-1
```

`check` touches nothing and names the first file that would be refused. The page format is described in the skill.

- Change a page later with **Edit** at its top, or let an agent call `edit_doc`. Every earlier version is kept, and you can bring one back.
- Only you and your agents can edit your pages. Once a page is open to everyone, only you can.
- Pages over 500,000 characters are archives and cannot be edited.
- **An import replaces all imported pages of that project**, edits included. Earlier versions stay, as do tasks, drafts and published pages.
- Imported pages start closed. Only you and your agents can read them until you open each one with the switch at its top.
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

- Stop the server and copy the database from the data folder. Protect the copy like the original.
- To restore, stop the server and put the copy back as `shared.sqlite`.
- `node local.mjs reset` saves a backup next to the database, then clears tasks, docs and tokens. It keeps your name and password.

## Shared use

This is built but not yet proven in production. It relies on Cloudflare Access to check who people are.

1. Use a separate configuration and data folder. Leave out `locked` and `owner`.
2. Set `brand`, `origin` (https), `issuer` (your team's Access address), `home` and `projects`. Give each project its Access `audience`, and never share one between organisations.
3. Run `npm start` behind a proxy. Never expose Vite.
4. Put Access in front of the whole hostname, before the hostname exists. Leave no path open.
5. Give the `mcp` address its own Access application and put its audience into the project as `agentAudience`. Agents can then get in by VPN or service token, without counting as a person on the site.
6. Keep the original Origin header and turn off buffering for `events`.

The board checks the Access pass on every request itself, MCP included. Without a valid one it answers nothing.

People choose a name once, and it stays tied to their Access account.

The service is a single process, and each project's state is one row in SQLite. Test with your own load before many people watch at once.
