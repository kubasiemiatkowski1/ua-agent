# UA Agent

An AI agent that checks paid user acquisition every day, proposes sized changes to live campaigns in Slack, and applies them only after a person approves.

I built and run the production version for a mobile games publisher's marketing team. It covers several games and ad networks and posts to the team's channel every weekday. This repo is a clean-room rewrite of its design, with demo data, made-up networks and placeholder thresholds. No code, data, rules or numbers from the original are included.

```bash
npm run demo   # a full day: the Slack post, then Apply, a double click, a stranger's click, Undo
npm test       # no dependencies to install (Node 20+)
```

## What a day looks like

```
[TEST] UA check for 2026-03-20: 4 item(s), 2 proposal(s)

== Game A
Proposal · Game A / US / Android · day 1
ROAS 0.0803 is 33% under goal 0.12. Pull back until it recovers.
Proposed: daily budget $400 -> $320 (far from goal: halfway to the cap). Look again in 3 days.
[Apply] [Skip]
...
On hold: Game A / DE / Android (thin sample (14 installs))

== Game B
Flag · Game B / JP / Android · day 1
ROAS 0.06 is 33% under goal 0.09. Pull back until it recovers.
No button: no safe write path on this network, change it by hand
```

## How it works

```mermaid
flowchart TD
  S[Scheduler, weekday mornings] --> P[Pull campaign x day rows]
  P --> M[Metrics from summed parts, ROAS on a matured window]
  M --> R[Fixed rules flag problems; thin samples become holds]
  R --> C[Case memory: streaks, quiet skips, levers still reading]
  C --> AI[AI review: rank, one line, lever and direction]
  AI --> G{Guardrails}
  G -->|passes| ST[Step table sizes the move]
  G -->|fails| F[Rule line only, no button, post says why]
  ST --> L[Autonomy ladder: flag, propose or apply]
  L --> LED[(Ledger)]
  LED --> POST[One Slack post, a thread per game]
```

```mermaid
sequenceDiagram
  participant U as Person in Slack
  participant E as Button endpoint
  participant Q as Queue
  participant W as Worker
  participant N as Ad network
  U->>E: Apply
  E->>E: verify Slack signature
  E->>Q: queue the click
  E-->>U: "Applying..." (under 3 s)
  Q->>W: click
  W->>W: approver? open? not expired? claim (one winner)
  W->>N: read live value
  alt value moved since the post
    W-->>U: stale, nothing written
  else
    W->>N: write
    W->>N: read back
    W-->>U: applied, with Undo (or "check" and an alert if it did not land)
  end
```

## What is AI and what is not

| Step | Who decides |
|---|---|
| Which numbers are pulled and how ratios are computed | Code. Ratios come from summed parts, never from averaged daily ratios |
| What counts as a problem | Code: fixed rules with thresholds in settings |
| Ranking, the plain-language line, which lever and which direction | The model, with a strict answer format |
| How far a lever moves | Code: a step table per network lever, with a cap and a floor |
| Whether the change happens | A person on the approver list, until a lever earns more autonomy |

The model's answer is treated as untrusted input ([`src/review/review.js`](src/review/review.js)):

- It must parse as the expected JSON, or the whole answer is dropped.
- **Every number in a line must exist in the facts the model was given.** A line with an invented number is dropped and the rule's own line is shown, without a button.
- The lever must be one the network allows, and the direction must match the rule.
- A refusal, a cut-off answer or a blocked call (AI budget used up) still produces the post, with rule lines, no buttons and a note saying why. Never a guess.
- The model's text never reaches a network. Only the step table's number does.

## Safety controls

| Control | What it prevents |
|---|---|
| Slack signature check, with a replay window | Fake or replayed clicks |
| Approver list, checked at click time | Anyone else changing a campaign |
| One-winner claim on each proposal | A double click applying twice |
| Read the live value before writing; refuse as `stale` if it moved | Overwriting a change someone made by hand |
| Read back after writing; `check` and an alert if it differs | A write that silently did not land |
| Step table in code, capped per network lever, with a floor | The model choosing a big move; cutting below a useful minimum |
| No new button on a lever the agent changed recently | Changing a campaign again before the last change has read |
| Buttons expire | Acting on old numbers |
| `off` / `dry` / `live` switch, per network, read at click time | Test posts with live buttons; a switch also stops buttons already posted |
| Every proposal in a ledger with its full status history | Changes nobody can account for; it is also the scorecard's input |
| All model calls through a budget-capped gateway ([`src/llm`](src/llm)) | Runaway AI spend |

## The autonomy ladder

| Level | What the agent does |
|---|---|
| 1 Flag | Explains, a person changes it by hand |
| 2 Propose | A sized change, one click on Apply |
| 3 Apply and tell | Applies, posts what it did, with Undo |
| 4 Apply and log | Applies and logs it |

Each network lever gets the lower of two levels: the most a person has switched on, and what its own track record has earned ([`src/scorecard`](src/scorecard)). The scorecard checks every applied change after it has had time to read: did the campaign move toward its goal? Thin samples count as inconclusive, never as wins. Pausing or creating campaigns never climbs past level 1.

In production the agent runs at levels 1 and 2. Level 3 and up are built here as the design the scorecard will unlock.

## Code map

| Folder | What |
|---|---|
| [`src/loop.js`](src/loop.js) | The daily run, end to end |
| [`src/engine`](src/engine) | Metrics, rules, case memory |
| [`src/review`](src/review) | AI review with guardrails, the step table |
| [`src/apply`](src/apply) | Ledger and the click worker (apply, skip, undo) |
| [`src/slack`](src/slack) | The daily post, signature check, the fast button endpoint |
| [`src/scorecard`](src/scorecard) | Outcome scoring and the autonomy ladder |
| [`src/llm`](src/llm) | Budget-capped model gateway, a fake model for the demo |
| [`src/mcp`](src/mcp) | MCP server so an assistant can answer "what did the agent flag today?" |
| [`src/config.js`](src/config.js) | Settings, switches and the network registry |

In production, settings live in a database and take effect without a deploy, networks are real API adapters, and the model call goes through the gateway in [`src/llm/gateway.js`](src/llm/gateway.js). The platform this runs on is in [creative-ops-showcase](https://github.com/kubasiemiatkowski1/creative-ops-showcase).

## Note

All games, networks, numbers and rules here are made up. The thresholds show the shape of the system, not advice on how to run campaigns.
