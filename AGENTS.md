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
| `mem_feedback` | When a retrieved entry was helpful, wrong, or stale |

## Protocol (do not skip)

1. **Session start:** call `mem_context` with the working directory `cwd`.
2. **Before non-trivial work:** call `mem_search` with a concrete query (error
   text, symptom, or goal). Prefer searching over guessing from training data.
3. **Respect the pack:** honour `## Preferences`. For `## Applies`, check
   `Applies when` / `Do not apply when`. Treat `## Do not use` as hard negatives.
4. **If reality conflicts with an entry:** call `mem_feedback` with
   `outcome=wrong` and a short `note` — do not silently ignore it.
5. **When you finish a non-trivial task:** call `mem_record` automatically,
   without waiting for the user. Use at least one evidence item (`quote` /
   `commit` / `path`). Include `applies_when` and `invalid_when` whenever you
   can. Evidence-backed writes are indexed immediately as `provisional`:
   searchable and usable now, with no human approval required. Include
   `applies_when` and `confidence >= 0.6` to publish `active`. Report the real
   status (`published`, `provisional`, or `pending_review` for
   sensitive/evidence exceptions); never call a `provisional` entry `active`.
   Do not record guesses or one-time trivia.
6. **Standing rules for this repo:** call `mem_remember` (use a stable
   `mem_key` when updating).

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
