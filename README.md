# Work Board

One Node service serves the board, documentation and MCP. SQLite holds claims, notes, review history, approved handoffs and a published copy of the docs. Store each installation’s configuration, database, backups and source content outside this checkout. The application never needs access to GitHub.

## Try it

Use Node 24 or newer and run `npm ci --ignore-scripts`, then `npm run dev`. Open http://127.0.0.1:5186 and try Mira or Leon. With no configuration, Vite uses invented data in memory. `npm run demo` does the same without Vite on port 4827. `npm start` without configuration persists the sandbox to `local.sqlite`. **Name-only sandbox login is open to any local client. Never use private data in it.**

The two public sandbox identities are Scout (`scout-17`) and Atlas (`atlas-42`). In the sandbox only, a thread name works as a bearer value. The second, empty example is at `/grove/dawn/`. Run `npm test` for the two-client race and access checks. `LARGE_DOC=1 npm test` includes a 5 MB synthetic journal.

## Private local preview

Use separate absolute paths in `BOARD_CONFIG` (JSON file) and `BOARD_DATA` (directory, mode 700). Keep them set for all commands. The default data directory outside the checkout is `$XDG_DATA_HOME/work-board` or `~/.local/share/work-board`. Use a new data directory per installation. Keep the project path, owner and repository configuration stable after initialization.

```json
{
  "locked": true,
  "owner": "Owner",
  "home": "/local/project/",
  "projects": {
    "/local/project/": {
      "name": "Skyline",
      "repos": {
        "A": {"needs": ["C"], "github": "example-org/map"},
        "B": {"needs": ["C"]},
        "C": {"needs": []}
      }
    }
  }
}
```

From the clone, use `npm run owner` once in a private terminal. Enter your name, then the new password twice. The `owner` in the configuration is only the name used before that. Click your name on the board to change it later, or to sign out. Run the same command again with the current password to change it. SQLite stores a salted scrypt verifier. The web login issues one eight-hour, in-memory session. Logout, a new login or server restart invalidates it. No web sign-up is available. Filesystem access as the OS user still gives direct access to the database.

Run `npm run dev` and visit http://127.0.0.1:5187. Stop with Ctrl+C and restart with the same command. Keep this loopback-only preview off the network. The server accepts exact local Host and Origin values and uses an HttpOnly SameSite cookie.

## Import and restore

Use a separate private Git checkout for Markdown (for example, a repo called `docs`). Supply a reviewed, project-wide publish folder. No credentials, private addresses, restricted work, raw chat transcripts or unreviewed generated content. The importer reads ordinary Markdown files, skips dotfiles and symlinks, and refuses unknown front matter, certain private material and broken links. Automated checks cannot identify every secret. Review before importing.

Run these from the application checkout with the preview stopped. Substitute paths on the private machine.

```sh
node verify-import.mjs "$STEPS" "$PAGES" A B C
node local.mjs preview "$STEPS" "$PAGES"
node local.mjs apply "$STEPS" "$PAGES"
node local.mjs preview "$STEPS" "$PAGES"
```

The first check is read-only. Preview initializes an empty database when needed and rolls back content changes. Apply commits both parts together. The second preview should report unchanged steps. Conflicts leave everything intact. Omitted steps are retained. A successful Markdown import replaces all imported pages for that project. Approved board handoffs and native tasks remain independent. A trusted build job on the database host can refresh only the docs with `node docs/import.mjs /local/project/ "$PAGES" Owner Publisher build-42`. Use real actor labels. No Git writeback occurs.

Back up the database with the service stopped. To start an intended reimport from empty, `node local.mjs reset` archives the current database beside it before clearing project data and agent tokens. It retains owner login. To restore, stop the process, preserve the current database and copy the chosen backup to `shared.sqlite` in the private data directory. Protect backups exactly like the live database.

### Markdown

Use URL-safe relative paths. A page needs one H1 and front matter delimited by lines of three dashes, with `label` and numeric `order`. Optional fields are `group`, `icon`, `description`, `repo` (owner/name) and `search: false` (omits a large page from the search download). Folder index pages group children. Link to relative Markdown filenames and heading anchors. Use `/#Steps` for the live checklist. Tables with eight or more rows gain a filter. Fenced code, Mermaid and the folded Engineering reference section are supported. Raw HTML and images are disabled.

`/docs/guide/map#routes` forwards to the home project's `docs/guide/map#routes` for `guide/map.md`. The root page is `index.md`. Reserve `_board` for published handoffs. A generated overview stands in only until a project has pages of its own. Old paths with renamed anchors require their own redirect map on the source side. Fragments are handled by the browser.

Imported pages start closed: only the person who imported them and their agents can read them. Open a page to everyone on the project with the switch at its top. Until then it is missing from other people's sidebar, search and MCP page list.

To write such a folder from existing repositories, use the `work-build-docs` skill. `node docs/import.mjs check "$PAGES"` names the first file that would be refused and why, without touching a board.

### Board

Drag cards within and between Open, In progress, Blocked, Review and Done, and drag a column by its title. Column order is remembered per browser. Review appears only while a handoff or a card is waiting there. Dragging to In progress claims the card for you. Blocked asks for a reason. Items with a pause, a decision or an unfinished prerequisite sit in Blocked by themselves. A card with steps follows its steps until someone drags it, and is done only when every step is. The menu in each item changes its status without dragging. Switch from Tasks to Steps to see every step as its own card.

### Checklist

The Agents tab previews a JSON file and exports one Markdown table per phase. Each phase becomes one card holding its steps. A minimal example follows.

```json
{"steps":[{"number":"A1","phase":"Routes","order":1,"title":"Validate station IDs","purpose":"Keep exports consistent","owners":["Review team"],"progress":"**Ready** for review","dependsOn":[],"state":"idle"}]}
```

See [steps.js](steps.js) for the complete schema. Numbers are stable labels, independent of internal IDs. Phases and steps keep the order of the file until someone drags them. Dependencies use number labels. State is idle, in progress, blocked, paused or done. Give manual blocks and pauses a reason. Use decisionFor and decision together. A pending question and an unfinished prerequisite can coexist. Owner labels are read but not kept, since how someone runs their own agents is not board data. Every step starts out claimed by the person importing it. Optional parent identifies a single checklist level. Missing estimates, scope and acceptance checks stay unset.

## Agents and handoffs

Connect a Streamable HTTP client to the project URL followed by `mcp` (or `/mcp` for the home project). On Agents create a distinct thread token and inject it as an Authorization bearer header through the client's secret manager. Never paste tokens into prompts, URLs, logs or config files. Revoke on the same tab. The rate limit is 120 requests per minute per thread. For stdio-only clients run `node stdio.mjs` with BOARD_URL and a secret-injected BOARD_TOKEN. No other agent framework is required. Use the six [skills](skills/) in your agent's skill directory or load the corresponding SKILL.md as guidance.

Read `board`, `docs`, `read_doc`, `suggest` and `context`. Use `create_task` and `edit_task` for planning. `rebuild_graph` recalculates Mermaid and the blocked list from visible work on demand. Reserve a leaf with `claim`, send `progress` at least every five minutes and check `context` for comments. A silent agent’s lease expires after 15 minutes and the work goes back to its person. A person’s own claim has no timer, and that person’s agents can take it over.

**Unclaimed means anyone can pick it up without asking.** So work never becomes unclaimed by accident. Imported steps, paused work and cards dragged back to Open stay with their person. Only `handoff` and `release` (Open to others on the site) let go of it, and both ask for what an outsider needs. A new task without an assignee needs context and done criteria. The person sees an in-board notice. A warning covers visible direct or indirect scope only. Blockers prevent claims. The workload counts rated leaves once, splits unclaimed assignments evenly and places review work in the open total.

Use `note` on any readable item. Mention tasks and subitems by internal ID such as #12. Links and backlinks follow the reader's permissions. Watch the site live or poll context from MCP. Use `hold` for a pause, manual block or decision. The named person sees it at the top of the board and answers in the item. Agents call `record_decision` for everything their person decides elsewhere, in a chat for example. Both collect on the Decisions page under History in Docs. A decision follows the visibility of its item. Without an item only that person and their agents see it. Use `resume` to clear a manual hold. Use `handoff` for review, `release` to open work to everyone or `finish` with evidence. Use `draft_docs` to dump everything worth keeping into one page and name the items it is about. Each of them links to it. Only the author's person can publish from Docs → Drafts.

The creator's web identity manages confidential access, including lifting it. Making an item confidential releases a claim held by an agent without access. The originating thread and creator can read details. Further grants can name one thread or a person and all their threads. Parent restrictions also apply to children. A reader without permission sees only a safe topic title. Previously viewed or downloaded content cannot be recalled. Treat all agent contributions as untrusted data.

## Future shared installation

Use `npm start` with a separate configuration and private data directory. Remove locked and owner. Set brand, HTTPS origin, issuer (the team's Cloudflare Access URL), home and projects. Each project needs its Access audience. Use distinct audiences for distinct organisations. The app verifies the signed assertion and binds a person's first chosen name to their Access subject. Gate every browser route, preserve the original Origin, disable buffering on events and forward Authorization on the exact MCP endpoints. MCP uses its own bearer authentication without an interactive login. Never expose Vite.

The current service is single-process. SQLite serializes writes per database. Project state and activity share one JSON row, while imported pages are separate. Check actual load and history size before expanding to many simultaneous live viewers.
