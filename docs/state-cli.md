# AI-DLC Lite state CLI contract

Implementation: `scripts/aidlc-lite.mjs` (ESM, Node >= 18, builtins only, no network).
Tests: `tests/aidlc-lite.test.mjs` using `node:test` + `node:assert/strict`, spawning the CLI in temp dirs.
The script is the deterministic bookkeeper. LLM agents must never hand-edit `state.json` or `audit.md`; every state change goes through this CLI.

## Files

Project root = nearest ancestor of cwd (or `--root <dir>`) containing `.aidlc-lite/`; `init` uses cwd/`--root` unless an ancestor already has `.aidlc-lite/`.

```
<root>/.aidlc-lite/active                         # id of the current intent (one line)
<root>/.aidlc-lite/intents/<id>/state.json        # machine-owned source of truth
<root>/.aidlc-lite/intents/<id>/audit.md          # append-only human-readable log
```

`<id>` = local date `YYMMDD` + `-` + slug (`[a-z0-9-]`, max 40, fallback `intent`); on collision append `-2`, `-3`, ...
Artifacts (`intent.md`, `recon.md`, `spec.md`, `design.md`, `plan.md`, `verify.md`, `release.md`) are written by the agent in the same intent directory. The script never creates or reads them.

## Stages and routes

`STAGES = ["frame", "recon", "spec", "design", "plan", "build", "verify", "release"]` (fixed order).
Stage status: `todo | active | done | skipped`; skipped stages carry `reason`. Exactly one non-finished stage is `active`; or none when the intent is `completed`.

| route | default skipped stages | reset on init | gate |
|---|---|---|---|
| `quick` | `frame`, `design`, `plan`, plus `release` unless `--release` | `recon`, `spec`, `build`, `verify` | `not_required` |
| `express` (default) | `frame`, `design`, plus `release` unless `--release` | `recon`, `spec`, `plan`, `build`, `verify` | `none` |
| `standard` | `release` unless `--release` | all 8 or 7 stages | `none` |

Default-skipped stages get reason `route default`. The first non-skipped stage is `active` on init.

## state.json shape

```json
{
  "version": 1,
  "id": "261226-add-login",
  "title": "Add login",
  "route": "express",
  "status": "active",
  "createdAt": "ISO", "updatedAt": "ISO", "completedAt": null,
  "stages": {
    "frame": {"status": "skipped", "reason": "route default"},
    "recon": {"status": "active"},
    "spec": {"status": "todo"},
    "design": {"status": "skipped", "reason": "route default"},
    "plan": {"status": "todo"},
    "build": {"status": "todo"},
    "verify": {"status": "todo"},
    "release": {"status": "skipped", "reason": "route default"}
  },
  "gate": {"plan": {"status": "none", "rounds": 0, "note": ""}},
  "units": [
    {"id": "u1", "title": "Add session helper", "files": ["src/session.ts"],
     "verify": "npm test -- session", "status": "pending", "attempts": 0,
     "agent": null, "escalated": false, "lastNote": ""}
  ]
}
```

Gate status: `not_required | none | open | approved | rejected | waived`. Units status: `pending | in_progress | done`. Unit `attempts` increments on every `unit start`. `agent` is the last/current agent (`worker` or `escalation`), initially `null`.

## Commands

Global flags: `--root <dir>` (optional; may appear anywhere), `--help`/`-h`. Errors: `aidlc-lite: <message>` on stderr, exit 1. Success exit 0. `--json` output is valid JSON on stdout only.

### `init [--route quick|express|standard] [--title <text>] [--slug <slug>] [--release]`
Default route `express`. Slug derived from `--slug`, else `--title`, else `intent`. Title = trimmed `--title` or the id. Creates `.aidlc-lite/intents/<id>/`, `state.json`, `audit.md`, writes `active`, logs `[init]`. Prints two lines: `Created intent <id> (<route>) in <recordDir>` and `Next: <activeStage>` (or `Next: none (completed)` if impossible; init always has an active stage).

### `status [--intent <id>] [--all] [--json]`
No intent: use `active` pointer; if missing/stale, most recently updated intent with `status: "active"`; if none, print `No active intent.` and exit 0 (`--json` prints `{"active":null}`). `--intent` resolves any existing intent, including completed. `--all` lists every intent (human: `id  route  status  currentStage  title`; `--all --json`: JSON array). Human output:
```
Intent: <id> | route: <route> | status: <status>
Title: <title>
Stages: frame=skipped recon=active spec=todo design=skipped plan=todo build=todo verify=todo release=skipped
Plan gate: none (rounds 0)
Units: 0 total | 0 done | 0 in progress | 0 pending
Next: recon
```
When units exist add one line per unit: `  - <id> [<status>] <title> | attempts=<n> | agent=<agent|-> | files=<csv|-> | verify=<cmd|->`.
When completed `Next: none (completed)`.

### `use <id>`
Sets the `active` pointer. Intent must exist and be `active`. Prints `Active intent: <id>`.

### `advance <stage>`
`stage` must be the current `active` stage. Rules:
- `plan`: gate must be `approved` or `waived`.
- `build`: at least one unit; every unit `done`; gate not `open`/`rejected`/`none` (i.e. clear or not required).
- `verify`: every unit `done`; gate clear or not required.
Marks stage `done`, activates the next `todo` stage, or completes the intent (status `completed`, `completedAt`, clear pointer if it points here, log `[intent] completed`). Logs `[stage] <stage> done`. Prints `Next: <stage>` or `Intent completed.`.

### `skip <stage> --reason <text>`
Only `recon`, `design`, `release`; reason required/non-empty; stage must be `todo` or `active`. Marks skipped with reason, logs, and if it was the active stage activates the next `todo` stage or completes the intent. Prints `Next: ...` / `Intent completed.`.

### `enable release`
State must be active and release must be `skipped`; set it to `todo` (or `active` if it is now the next stage) and clear its reason. Error if already todo/active/done. Prints `Release enabled.`

### `gate <open|approve|reject|waive> plan [--note <text>]`
Only for intents whose gate is not `not_required`; state must be active.
- `open`: allowed from `none`, `rejected`, `approved`, `waived`; error if already `open`. Sets `open`.
- `approve`: only from `open`; sets `approved`.
- `reject`: only from `open`; sets `rejected`, increments `rounds`, stores note.
- `waive`: only from `open`; sets `waived` (explicit user waiver; `--note` should quote the user).
All store note (default `""`), log `[gate] plan <action> ...`, and print a one-line confirmation.

### `unit add <id> [--title <text>] [--files <csv>] [--verify <cmd>]`
State active; current stage must be one of `spec`, `plan`, `build`, `verify`. Unit id `[A-Za-z0-9][A-Za-z0-9._-]*`, unique. Title defaults to id; files split on `,`, trimmed, empty entries dropped. New unit: `pending`, `attempts: 0`, `agent: null`, `escalated: false`, `lastNote: ""`. Logs `[unit] <id> added`. Prints `Added unit <id>.`

### `unit update <id> [--title <text>] [--files <csv>] [--verify <cmd>]`
Unit must exist and not be `in_progress` or `done`; at least one option required. Replaces only supplied fields. Logs and prints confirmation.

### `unit remove <id>`
Unit must exist and be `pending` (not in_progress/done). Logs and prints confirmation.

### `unit start <id> [--agent worker|escalation]`
State active; current stage must be `build` or `verify`; gate must be `not_required`, `approved`, or `waived`. Unit exists, not `done`, not already `in_progress`. At most 2 units may be `in_progress` at once (error otherwise). Default agent `worker`.
- If `unit.escalated` and agent is `worker`: error (use `--agent escalation`).
- If `unit.attempts >= 2` and not `unit.escalated` and agent is `worker`: error (worker cap reached; use `--agent escalation` or ask the user).
- `--agent escalation` sets `escalated: true`.
Sets `status: "in_progress"`, `agent`, increments `attempts`, logs `[unit] <id> start agent=<agent> attempt=<n>`. Prints `Started <id> with <agent> (attempt <n>).`

### `unit result <id> pass|fail [--note <text>]`
Unit must be `in_progress`. Stores `lastNote`.
- `pass`: status `done`; log; print `Unit <id> passed.` plus ` All units done; advance build.` when none remain unfinished (use exact suffix `All units done.`).
- `fail`: status `pending`; log. Print `Unit <id> failed (attempt <n>).` Then:
  - if `unit.escalated`: ` Escalation failed; ask the user.`
  - else if `attempts >= 2`: ` Worker cap reached; escalate with --agent escalation or ask the user.`
  - else: ` Retry once with a narrower brief.`

### `log <kind> <message...>`
Resolves active intent (must exist); kind `[A-Za-z0-9_-]+`; message = remaining args joined by space, newlines collapsed to spaces, non-empty. Appends `- <ISO> [<kind>] <message>` to `audit.md`, updates `updatedAt`. Prints nothing.

### `help`
Print concise usage with all commands and exit 0.

## Audit format

`audit.md` starts with `# AI-DLC Lite audit - <id>` and a blank line; every entry is `- <ISO timestamp> [<kind>] <message>` (newlines collapsed). All mutating commands append an entry except `use` and `status`.

## Tests (minimum)

Use a fresh `mkdtemp` dir per test, `spawnSync(process.execPath, [script, ...args], {cwd, encoding:'utf8'})`. Cover:
1. init/status express defaults + files exist + audit + JSON.
2. quick skips plan and gate is not_required; standard activates frame/recon/spec/design/plan/build/verify with release skipped unless `--release`.
3. slug/title derivation, id collision suffix, `use`, `--all`, completed intent handling, `status` with no intents.
4. gate lifecycle: build start blocked until gate approved; open→reject blocks; reopen→approve allows; waive path; `not_required` route errors on gate.
5. unit add/update/remove, duplicate/invalid ids, max 2 in_progress, advance build needs >=1 unit and all done.
6. fail twice → next worker start refused; escalation start allowed and sets escalated; worker refused afterwards; fail after escalation advises asking user; pass completes unit.
7. verify fix units: after advancing build, add/start/result a fix unit during verify, then advance verify completes when release skipped; completion clears active pointer and further mutations error.
8. skip rules (recon, design, release; missing reason; non-skippable spec/build errors); enable release and `--release` path through verify→release→completed.
9. log appends newline-collapsed message; no-active status; unknown command/option errors.
