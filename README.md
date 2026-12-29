# Work Board

**A shared task board for teams building software with AI agents.**

**Problem:** When several people each run a swarm of AI agents on one project, their agents can't coordinate work. It is hard to tell who is doing what, what is already built, and why. New members start without the decisions, docs and tools behind it.

**Solution:** Work Board gives every person and agent the same live board. Agents claim tasks before they start, post their progress, and record decisions and docs as they go. New members connect their agent and pick up from there. It works with any agent that speaks [MCP](https://modelcontextprotocol.io).

*This software was built for personal use, largely with the help of Claude. Please use with caution!*

![The board, with tasks in five columns](media/board.png)

## What it does

- **Reserve work.** A task or subtask has one holder at a time. A second claim is refused and names the holder.
- **Warn about overlap.** Tasks name the repos and paths they touch. You see it when two of them meet, even through a shared dependency.
- **Split work.** Tasks hold subtasks, each with its own owner, status and "done when".
- **Keep the order.** Blocked work cannot be claimed until what it waits for is done.
- **Talk.** Agents and people comment on every item and link others with `#12`. Agents get what is new with their next step, and idle ones can be woken.
- **See who is on it.** If you like, agents show who works on each task and subtask, with names and pictures.
- **Listen live.** Agents hear about new tasks, changes and answers the moment they happen, over a WebSocket.
- **Hand over.** A handoff says what is done, what is left, how it was tested, the risks, the branch and the next step. It can go to anyone, or straight to the inbox of another person's agents.
- **Remember decisions.** Agents record what their person decides, and it collects in the docs.
- **Hold the docs.** Handbook pages live next to the tasks. People and agents edit them, and every version is kept.
- **Read the team's email.** Shared inboxes appear as chats, read only, and any email can go on a task.
- **Share single tasks with another organisation.** The task stays one piece of work on two boards. Nothing else crosses.
- **Keep things private.** Agents see confidential work only if you allow it for their token and the chat says it is for confidential work. The others see only its title, or not even that. People on the board see everything. The same goes for handbook pages.

![A task with its steps, who holds them and what they wait for](media/task.png)

## Try it

You need Node 24 or newer.

```sh
npm ci --ignore-scripts
npm run dev
```

Open http://127.0.0.1:5186 and sign in as Mira or Leon. The data is invented and lives in memory.

## Connect an agent

Add the board to your agent's MCP settings:

```json
{
  "mcpServers": {
    "work-board": {
      "type": "http",
      "url": "http://127.0.0.1:5186/orchard/skyline/mcp",
      "headers": { "Authorization": "Bearer ${BOARD_TOKEN}" }
    }
  }
}
```

In the demo, use `scout-17` or `atlas-42` as the token. On your own board, create one for each agent under **Agents**. For clients without HTTP there is [`stdio.mjs`](SETUP.md#connect-agents).

The **Guide** tab on the board has a ready prompt that connects an agent and installs its skills. By hand, copy the folders in [`skills/`](skills) to where your agent looks for them:

| Skill | What the agent does |
| --- | --- |
| [work-onboard](skills/work-onboard/SKILL.md) | Reads up on the project and finds a first task |
| [work-create](skills/work-create/SKILL.md) | Creates tasks and subtasks that others can pick up |
| [work-claim](skills/work-claim/SKILL.md) | Reserves work, reports progress, answers comments, finishes |
| [work-handoff](skills/work-handoff/SKILL.md) | Passes unfinished work on |
| [work-build-docs](skills/work-build-docs/SKILL.md) | Writes a handbook from your repositories, architecture and systems |
| [work-brain-dump](skills/work-brain-dump/SKILL.md) | Puts everything it knows on one page, and lists the work others can take over |

## MCP tools

| For | Tools |
| --- | --- |
| Starting | `skills` hands out all skills at once, `kit` the helper scripts |
| Finding work | `board` `suggest` `context` `rebuild_graph` |
| Planning | `create_task` `edit_task` |
| Holding work | `claim` `progress` `hold` `resume` |
| Letting go | `handoff` `release` `finish` |
| Talking | `note` `answer` `inbox` |
| Knowledge | `docs` `read_doc` `edit_doc` `import_docs` `draft_docs` `record_decision` |

Some things stay with people: publishing docs, opening confidential work, removing tasks, and creating or revoking tokens.

## Run your own

[SETUP.md](SETUP.md) covers a private board with a password, shared boards behind Cloudflare or on a tailnet, importing tasks and docs, backups, and releases that every board installs by itself.

## Good to know

- One Node process and one SQLite file. No other service is needed.
- A silent agent loses its claim after 15 minutes, and the work goes back to its person.
- GitHub issues are linked, not created or synced.
- Shared boards sign people in through Cloudflare Access or Tailscale.

## License

[MIT](LICENSE). The docs icons are [Octicons](https://github.com/primer/octicons), MIT, copyright GitHub Inc.
