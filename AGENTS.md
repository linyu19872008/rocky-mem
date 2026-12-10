# Agent instructions — rocky-mem

This repository provides a local memory/experience service over MCP.
Treat rocky-mem as the project’s **experience layer**. Cursor Rules / this file
hold standing instructions; rocky-mem holds searchable lessons with provenance.

## Required MCP tools

| Tool | When |
|---|---|
| `mem_context` | Start of every non-trivial session (cheap; call unconditionally) |
| `mem_search` | Before starting a non-trivial task |
| `mem_get` | When a pack item needs full evidence or neighbours |
| `mem_record` | Automatically after a non-trivial task (evidence mandatory) |
| `mem_remember` | When a standing preference/fact/constraint changes |
| `mem_feedback` | When a retrieved entry contradicted what you observed, or is stale |
| `mem_rate` | After applying an experience, when you have a 0.0–10.0 quality signal |

## Protocol

The canonical protocol is the MCP server's `Instructions` (returned at
initialize). This section mirrors it so repository work does not depend on the
host surfacing that block. If they disagree, the server wins.

1. **Session start:** call `mem_context` with the working directory `cwd`.
2. **Before non-trivial work:** call `mem_search` with what you observe (error
   text, symptom, component), not your hypothesis. Prefer searching over
   guessing from training data.
3. **Respect the pack:** honour `## Preferences`. For `## Applies`, check
   `Applies when` / `Do not apply when`. Treat `## Do not use` as hard negatives.
4. **Contradiction:** call `mem_feedback` with `outcome=wrong` and a short
   `note`. Only file feedback when a retrieved entry actually misled you or
   went stale — not for every task.
5. **End of task:** call `mem_record` automatically, evidence mandatory
   (`quote` / `commit` / `path`). Add `applies_when`, `invalid_when`, and
   `confidence >= 0.6` to publish `active`; otherwise the entry is `provisional` but still
   searchable. `pending_review` is reserved for sensitive or evidence-exception
   cases. Report the real status; never call a `provisional` entry `active`.
   Do not record guesses or one-time trivia.
6. **Visible receipt:** after applying and rating an experience, end the answer
   with exactly one line: the `receipt.summary` returned by `mem_rate`. If applied
   but not rated, use `rocky-mem: used e_…; rating pending`. No receipt for
   search-only/read-only work.
7. **Standing rules for this repo:** call `mem_remember` (use a stable
   `mem_key` when updating).

Inputs are schema-validated: allowed enum values, ranges, and defaults are in
`tools/list`, not just in these instructions.

## What belongs where

- **Remember (memory):** current preferences and constraints — “use pnpm”.
- **Record (experience):** conditional lessons — “ConfigMap file mounts lag
  during short rollouts; checksum annotation; not for API-read configs”.
- **Do not store:** secrets, tokens, private keys (redaction will reject L4).

## Trivial tasks (skip search)

One-line renames, pure formatting, or questions answered entirely by open files
may skip `mem_search`. Prefer still calling `mem_context` once per session.

## Headless Chrome QA (hard rule)

Any headless Chrome run on macOS **must** pass `--use-mock-keychain` and **must not**
override `HOME`. A fake `HOME` makes Chrome's Safe Storage look for a login
keychain that does not exist, and macOS raises a "Keychain Not Found" dialog on
every launch. Prefer the checked-in helper:

```bash
./scripts/qa-shot.sh http://127.0.0.1:7432/ /tmp/rocky.png 1440 900 2
```

`--use-mock-keychain` uses a throwaway encryption key for the temp profile; never
sign into a real account inside such a profile.

## MCP transport (one live store)

Cursor and DSH must talk to **one** live SQLite DB, not a per-workspace
`.local/rocky-mem.db`. Use the checked-in launcher:

```bash
./scripts/rockymem-mcp.sh
```

It runs the installed binary at `$HOME/.local/bin/rockymem` against
`$HOME/Library/Application Support/rocky-mem/rocky-mem.db`; override with
`ROCKYMEM_BIN`, `ROCKYMEM_HOME`, or `ROCKYMEM_DSN` if needed.
