---
name: aidlc-lite
description: Lightweight AI-Driven Development Life Cycle for OpenCode. Use for /aidlc requests to take a feature, bug fix, refactor, or shipping task through recon, spec, optional design, plan gate, bounded worker units, verification, and release with lean state and audit files.
---

# AI-DLC Lite (OpenCode)

A compact adaptation of AWS AI-DLC for this OpenCode setup: cloud **main** plans, reviews, and owns gates; local Strata **worker** makes bounded edits; **explore** does recon; **adversary** tests from the spec only; **escalation** takes over after the worker fails twice.

**Core loop:** state on disk → one stage at a time → human at the plan gate → one unit per worker brief → evidence before "done".

## Token rules

- `LITE` below means `node "$HOME/.config/opencode/scripts/aidlc-lite.mjs"` (if absent, use `node .opencode/scripts/aidlc-lite.mjs`). Run it with the shell tool; read its output. Do not `cat` `state.json`; use `$LITE status`.
- Never hand-edit `state.json` or `audit.md`. Every state change goes through `$LITE`; artifacts (`intent.md`, `recon.md`, `spec.md`, `design.md`, `plan.md`, `verify.md`, `release.md`) are plain markdown you write in the intent's record dir shown by status.
- Read files narrowly. Load `references/briefs.md` before the first delegation and `references/artifacts.md` before writing the first artifact; do not load them again unless needed.
- Chat is terse: status line, gate package, final report. No narration between tool calls.

## Startup

1. Run `$LITE status --json`. Resolve `$ARGUMENTS`:
   - `help` or `--help`: print the routes and commands from this skill, briefly. Stop.
   - `status`: show `$LITE status` and stop.
   - No active intent and no request: say `No active intent. Use /aidlc [quick|express|standard] <request>.` Stop.
   - Active intent and no request, or `resume`/`continue`: resume at its current stage (step 3).
   - Active intent and a new request: ask one `question` — `Continue <id>` or `Start a new intent`. On new, create it; the old intent stays on disk.
2. New request: parse an explicit leading route (`quick`, `express`, `standard`) and flags `--review`, `--release` (keep them out of the title). Otherwise infer the route from the table below. Run `$LITE init --route <route> --title "<short title>" [--release]`. State the route and why in one line. A route is fixed once chosen; if the user corrects it before the plan gate, start a new intent with the right route and say the old one is superseded (never delete it).
3. Active intent: check `Next` and `Plan gate` in status. If gate is `open`, re-present the plan gate (see **Plan gate**). Otherwise continue with the current stage below. Read only `spec.md`, `plan.md`, and the current stage's artifact as needed.

## Routes

| Route | Use when | Stages after init | Plan gate | Adversary |
|---|---|---|---|---|
| `quick` | Known bug, small refactor, docs/tests-only, or a change likely within ~2 files | `recon` → `spec` → `build` → `verify` (`plan` skipped; units go in `spec.md`) | none | only on a risk trigger or `--review` |
| `express` (default) | Clear, bounded feature or POC, about one component | `recon` → `spec` → `plan` → `build` → `verify` | yes | only on a risk trigger or `--review` |
| `standard` | New product, ambiguous or multi-component work, architecture, migrations, risky redesign | `frame` → `recon` → `spec` → `design` → `plan` → `build` → `verify` | yes | required unless the user declines |

**Risk triggers:** auth/permissions, payments, personal or secret data, migrations or deletions, public APIs/contracts, concurrency, parsing/file I/O, dependency or infrastructure changes, anything hard to undo.
`--release` keeps the `release` stage for any route; otherwise it is skipped. `--review` forces the adversary in any route. If the user asks to ship later while the intent is active, run `$LITE enable release`.

## State commands

```
$LITE init --route <route> --title "<text>" [--release]
$LITE status [--all] [--json]
$LITE advance <stage>                    # current stage done; activates next or completes
$LITE skip <stage> --reason "<text>"     # only recon, design, release
$LITE enable release
$LITE gate open|approve|reject|waive plan [--note "<text>"]
$LITE unit add <id> [--title "<text>"] [--files "<csv>"] [--verify "<cmd>"]
$LITE unit update <id> [--title "<text>"] [--files "<csv>"] [--verify "<cmd>"]
$LITE unit remove <id>
$LITE unit start <id> [--agent worker|escalation]
$LITE unit result <id> pass|fail [--note "<text>"]
$LITE log <kind> "<message>"
```

`init` makes the first non-skipped stage active. `advance` requires the stage to be active and enforces gate/unit rules. Script errors are real: fix the state, do not bypass.

## Stage playbook

### frame (standard only)
Write `intent.md` from the user's words (template in `references/artifacts.md`): problem, users, goals/success measures, non-goals, constraints, assumptions. Ask at most 1–3 blocking questions with the `question` tool only when an assumption would be unsafe; otherwise record assumptions and proceed. `$LITE advance frame`.

### recon (all routes; conditional)
If the workspace has no meaningful existing code, run `$LITE skip recon --reason "greenfield workspace"`. Otherwise dispatch `explore` with the recon brief from `references/briefs.md`; it returns a compact map (stack, build/test/lint commands, entry points, relevant files, conventions, test setup, risks). Write `recon.md` (≤1 page), then `$LITE advance recon`. Do a one-step lookup yourself only when the answer is a single obvious file; bulk recon goes to `explore`.

### spec (all routes)
Write `spec.md` from the request and `intent.md`/`recon.md`. Number every acceptance criterion `AC1`, `AC2`, … with a concrete check. Include goal, in/out of scope, interfaces/data changes, assumptions, risks, and exact verification commands. Ask only blocking questions. For `quick`, keep it ≤30 lines and include the 3-line unit sketch in it. `$LITE advance spec`.

### design (standard only)
Write `design.md` (≤1 page): approach, components/data flow, interfaces, 2–3 key decisions with why, failure/rollback, test strategy. No boilerplate diagrams or restating the spec. Skip only with `$LITE skip design --reason "<why no design decisions exist>"`. `$LITE advance design`.

### plan (express/standard)
Write `plan.md` (template in `references/artifacts.md`): ordered units, each with id, title, files, change, verify command, dependencies. A unit must fit one Strata worker brief: **≤2 files and ≤10 tool steps**. Order units so the earliest slice is runnable and testable. Aim for the fewest units that still verify independently; split any unit that cannot be described in ≤120 words.

Add every unit: `$LITE unit add u1 --title "..." --files "a,b" --verify "..."`. Then self-check and fix the plan before the gate: every AC is covered by a unit/test, no unit exceeds 2 files, paths and commands are real (from recon), no design gap.

**Plan gate** (express/standard): run `$LITE gate open plan`, then post a compact package (≤15 lines): goal, route, AC count, unit table (id | title | files | verify), key decisions/risks, artifact paths. Call the `question` tool with options `Approve plan` and `Request changes`. **Hard stop**: write no product code while the gate is open.
- Explicit approval → `$LITE gate approve plan --note "approved by user"`, then `$LITE advance plan`.
- Request changes → `$LITE gate reject plan --note "<feedback>"`. Revise `spec.md`/`design.md`/`plan.md` and units (`unit update` / `unit remove`), then `$LITE gate open plan` and present again.
- Explicit user request to skip approval (only if the user raises it) → `$LITE gate waive plan --note "<user's words>"`, then `$LITE advance plan`. Never offer a waiver unprompted.
- Approval plus a small tweak → update plan/units first, then approve and advance. Material scope change → treat as request changes.

For `quick`, there is no plan stage or gate: add units after the spec and `$LITE advance spec` activates build.

### build (all routes)
Loop until every unit is `done`:
1. Pick the next unit (dependencies first). Run `$LITE unit start <id>`. Dispatch `worker` with the worker brief from `references/briefs.md` (≤120 words, point to `plan.md`/`spec.md`, exact files, exact verify command, "return NEEDS_SCOPE if the brief is too small or too large"). Never paste whole artifacts into a brief.
2. Parallelism: at most two workers at once, only for independent units with **disjoint files** and non-conflicting verify commands. Otherwise sequential.
3. When the worker reports, read its changed files/diff yourself and run the unit's verify command. Worker claims are not evidence.
4. Pass → `$LITE unit result <id> pass --note "<verify output tail>"`. Fail → `$LITE unit result <id> fail --note "<specific failure>"`; retry once with a narrower brief that includes the failing output. After two failed worker attempts, call `$LITE unit start <id> --agent escalation` and dispatch `escalation` with the escalation brief. If escalation fails, stop and ask the user one focused question (narrow scope, try another approach, or stop). Never start a third worker attempt.
5. If the worker returns `NEEDS_SCOPE` or the plan itself is wrong, fix the plan/spec (split, merge, or update units) before spending attempts. Log decisions with `$LITE log decision "<what and why>"`.

You do not edit product code while a worker unit is in play. If no subagent is available, implement inline under the same ledger (`unit start <id> --agent escalation` as the inline fallback), tests, and review.
When all units are done, `$LITE advance build`.

### verify (all routes)
1. Run every full verification command from `spec.md` (tests, typecheck, lint, build) with the shell tool. Record exact commands, exit codes, and output tails.
2. Adversary: load `references/briefs.md` and dispatch `adversary` when the route requires it, a risk trigger applies, or `--review` was given. It writes new tests from the spec/public surface only — it must not read implementation files, existing tests, or git history, and must not edit product code. Valid failures become fix units: `$LITE unit add fix1 ...`, `$LITE unit start fix1`, fix with `worker` (or `escalation` if the unit already burned two attempts), run the tests, `unit result pass`, then re-run full verification. Adjudicate each finding; log dismissed findings with a reason. Stop after two adversary rounds on the same issue and ask the user. If no adversary runs, record why; if the user explicitly declined it, record `waived by user`.
3. Any failure creates a fix unit in `verify` and follows the same attempt/escalation rules. Do not mark the stage done while any AC or required check fails.
4. Write `verify.md`: AC-by-AC table (AC → evidence/test → result), commands with exit codes, adversary outcome, residual risks. Every AC needs evidence; none means not done.
5. `$LITE advance verify`. If `release` is skipped the intent completes here and the active pointer clears.

### release (only when enabled)
Write `release.md`: preconditions, build/package steps, config/secrets by name only, migration/rollback, health check, post-deploy verification, owner. Execute a deployment, migration, push, or publish only when the user explicitly asked and confirmed that action; always ask before irreversible steps. When the checklist is done, `$LITE advance release`.

## Hard rules

- **Gates:** a gate is approved only by an explicit message from the user in this conversation. Never infer approval from silence, earlier approval, or your own judgment. If a user asks a side question while the gate is open, answer it and say the plan still waits.
- **Stop and ask** (one `question` call) only for: the plan gate; material scope changes; irreversible/destructive/security-sensitive actions (migrations, mass deletions, installs, pushes, deploys, secret handling); worker cap plus failed escalation; missing access/credentials; genuinely contradictory requirements. Do not ask what a file lookup can answer.
- **Material scope change after approval:** update spec/plan and units, run `$LITE gate open plan`, present the delta, and hard stop for approval before continuing affected work.
- **Evidence:** no "passing", "done", or "fixed" without a command you ran and its exit code/output in this conversation. Never invent test results or file paths.
- **Worker contract:** fresh worker per unit; ≤2 files; brief ≤120 words; point to files, do not paste them; no commits/pushes/installs; it returns ≤12 lines. Local Strata inference is slow per prompt, so keep prompts small and specific.
- **Safety:** never commit, push, deploy, delete branches, run destructive commands, read `.env` files, or install dependencies unless the user explicitly asks. Workers and the adversary cannot do these things; neither do you by default.
- **Assumptions:** state assumptions in artifacts or the final report; if one is load-bearing and unverifiable, ask.

## Final report

When the intent completes (or when stopping mid-way), reply in ≤15 lines:

```
Result: <completed | stopped at stage X> | route: <route> | intent: <id>
AC: <n>/<n> verified — <one line per failing/unverified AC, or "all pass">
Evidence: <commands> → <exit codes / key tail>
Adversary: <pass | n findings fixed | skipped reason>
Changed: <files>
Artifacts: <record dir>/spec.md, plan.md, verify.md, audit.md
Next: <single next step or "none">
```

No process recap. If more than 5 changed files, summarize by area. Point to `verify.md` for the full evidence table.
