# AI-DLC Lite for OpenCode

A lightweight adaptation of [AWS AI-DLC Workflows](https://github.com/awslabs/aidlc-workflows) for an OpenCode setup where a cheap cloud model plans and reviews and small local models do the bounded implementation work.

It keeps the parts of AI-DLC that change outcomes — a spec before code, a human plan gate, small independently verified units, spec-only adversarial tests, an audit trail, and evidence before "done" — and removes the engine, hooks, plugins, sensors, swarm/team machinery, ceremony switches, and long protocols. The whole kit is a command, one skill, two reference files, and a zero-dependency Node script.

## What it looks like here

| Route | Use when | Stages | Plan gate | Adversary |
|---|---|---|---|---|
| `quick` | Known bug, small refactor, docs/tests-only, likely ≤2 files | recon → spec → build → verify | none | only on risk or `--review` |
| `express` (default) | Clear, bounded feature or POC, about one component | recon → spec → plan → build → verify | yes | only on risk or `--review` |
| `standard` | New product, ambiguous/multi-component work, architecture, migrations, risky redesign | frame → recon → spec → design → plan → build → verify | yes | required unless declined |

`recon` is skipped for greenfield work. `release` is skipped unless `--release` is passed or enabled later. `--review` forces the adversary. The full rules are in [`skills/aidlc-lite/SKILL.md`](skills/aidlc-lite/SKILL.md).

## Role mapping

| Role | Agent | Job in AI-DLC Lite |
|---|---|---|
| Conductor / planner / gatekeeper | `build` (main, `opencode-go/deepseek-v4.1-flash#high`) | Route selection, artifacts, plan gate, diff review, final verification, release checklist |
| Recon | `explore` | Read-only repository map; returns a compact summary, main writes `recon.md` |
| Implementer | `worker` (local Strata model) | One fresh worker per unit: ≤2 files, ≤10 steps, ≤120-word brief, verify command, ≤12-line report |
| Independent tester | `adversary` | Fresh-context tests written from the spec/public surface only; never reads implementation or fixes code |
| Escalation | `escalation` (`opencode-go/deepseek-v4-pro#max`) | Takes over after two failed worker attempts on the same unit |
| Bookkeeper | `aidlc-lite.mjs` | Deterministic state transitions, gate/unit rules, attempt caps, active intent pointer, audit log |

Two workers may run at once only for independent units with disjoint files. The script enforces the two-in-progress cap, the plan gate before any unit starts, and the two-worker-attempts cap.

## Lifecycle

```text
/aidlc <request>
  │
  ├─ init ──────── state.json + audit.md in .aidlc-lite/intents/<id>/
  ├─ frame ─────── intent.md                         (standard only)
  ├─ recon ─────── recon.md     [skip if greenfield]
  ├─ spec ──────── spec.md with numbered ACs + verification commands
  ├─ design ────── design.md                         (standard only)
  ├─ plan ──────── plan.md + unit ledger → PLAN GATE (express/standard)
  ├─ build ─────── per unit: worker brief → diff review → verify → unit result
  │                 fail once → narrower retry; fail twice → escalation
  ├─ verify ────── full commands + adversary (when required) → verify.md
  │                 valid failures become fix units in the same stage
  └─ release ───── release.md, opt-in only               (if enabled)
        │
        └─ completed → concise report with evidence
```

Human gates are deliberately few:

1. **Plan gate** for `express` and `standard` (approve or request changes; a waiver is recorded only if you explicitly ask to skip it).
2. **Irreversible or sensitive actions** — migrations, mass deletion, installs, pushes, deploys, secret handling — always need your explicit confirmation, regardless of route.
3. **Stop points** — worker cap plus failed escalation, blocked access/credentials, or contradictory requirements. The agent asks one focused question.

## Install

Requirements: Node.js 18+, OpenCode with the `worker`, `explore`, `adversary`, and `escalation` subagents configured (as in this machine's `~/.config/opencode/opencode.json`), and the main agent on `build`.

From this repository:

```powershell
node install.mjs --dry-run    # show what would be copied
node install.mjs              # install into the global OpenCode config
```

`install.mjs` copies:

- `commands/aidlc.md` → `<config>/commands/aidlc.md`
- `skills/aidlc-lite/**` → `<config>/skills/aidlc-lite/**`
- `scripts/aidlc-lite.mjs` → `<config>/scripts/aidlc-lite.mjs`

The default `<config>` is `$OPENCODE_CONFIG_DIR`, else `$XDG_CONFIG_HOME/opencode`, else `~/.config/opencode`. Use `--dest <dir>` for another destination. It is idempotent, overwrites only those kit files, and deletes nothing. Start a new OpenCode session after installing so the command and skill are discovered.

> Note: if you sync global skills from a shared bundle with `update-skills.mjs --prune`, local-only skills such as `aidlc-lite` can be removed unless they are added to that bundle. Normal sync without `--prune` keeps it.

## Use

```text
/aidlc quick fix the retry loop in src/http.ts
/aidlc express add a due-date filter to the invoice list
/aidlc standard build an inventory API with Postgres and audit logging
/aidlc standard --release add SSO login
/aidlc express --review refactor the CSV parser boundary
/aidlc                         # resume the active intent (or say there is none)
/aidlc status                  # show active intent, stages, gate, units
/aidlc help                    # brief usage
```

Explicit route as the first word wins; otherwise the agent infers the route and says why in one line. If an active intent exists when you start new work, it asks whether to continue it or start a new intent; the old record is kept.

Inside OpenCode the main agent runs the state helper with:

```powershell
node "$HOME/.config/opencode/scripts/aidlc-lite.mjs" <command>
```

Only the main agent calls it. The worker never edits state, and nothing hand-edits `state.json` or `audit.md`.

### What lands in your project

```text
<project>/.aidlc-lite/
  active                                   # current intent id
  intents/<YYMMDD>-<slug>/
    state.json                             # script-owned source of truth (do not hand-edit)
    audit.md                               # append-only human-readable log
    intent.md                              # standard only
    recon.md
    spec.md
    design.md                              # standard only
    plan.md                                # express/standard
    verify.md
    release.md                             # only when release is enabled
```

Artifacts live in the project so a new session can resume from disk. Commit them if you want the decision trail in history, or add `.aidlc-lite/` to `.gitignore`. Nothing else is added to your project (no `opencode.json`, `AGENTS.md`, plugin, or hook changes).

## State CLI

The script is also usable directly:

```powershell
node "$HOME/.config/opencode/scripts/aidlc-lite.mjs" status --all
node "$HOME/.config/opencode/scripts/aidlc-lite.mjs" status --json
node "$HOME/.config/opencode/scripts/aidlc-lite.mjs" help
```

The full contract, state shape, and rules are in [`docs/state-cli.md`](docs/state-cli.md). Tests:

```powershell
node --test tests/aidlc-lite.test.mjs
```

## Compared with upstream AI-DLC

| | Upstream AI-DLC 2.x | AI-DLC Lite |
|---|---|---|
| Profiles | 11 | 3 (`quick`, `express`, `standard`) |
| Stages | 33 across 5 phases | 8 linear stages, many conditional per route |
| Agents | 14 domain personas | 5 roles mapped to this machine's OpenCode agents |
| Runtime | Native engine binary, hooks, OpenCode adapter plugin, skill/command generation | One command, one skill, one 0-dependency Node script |
| State and audit | Tool-owned state, 145-event audit, receipts, sensors, learnings diary | `state.json` + append-only `audit.md` with a small fixed event set |
| Gates | Approval per stage, plan approval, guard policies, review caps | Plan gate + explicit confirmation for irreversible/sensitive actions |
| Reviews | Stage reviewers, multi-iteration refute/repair | Main diff review + one spec-only adversary pass (when required) |
| Execution | Units/swarm/team modes, walking skeleton | Unit ledger tuned for one local Strata worker at a time (max 2 parallel) |
| Artifacts | Full per-stage tree, traceability, CodeKB, memory | Intent, recon, spec, design, plan, verify, release |

Use upstream AI-DLC instead when you need regulated traceability, multi-team/swarm orchestration, or formal stage-by-stage governance.

## Repository layout

```text
commands/aidlc.md                       # /aidlc slash command
skills/aidlc-lite/SKILL.md              # core workflow rules
skills/aidlc-lite/references/briefs.md  # explore/worker/escalation/adversary briefs + gate prompt
skills/aidlc-lite/references/artifacts.md # artifact and report templates
scripts/aidlc-lite.mjs                  # deterministic state/bookkeeping CLI
tests/aidlc-lite.test.mjs               # node:test coverage for the CLI
install.mjs                             # copies the kit into the OpenCode config
docs/state-cli.md                       # CLI and state contract
```

## Limits

- It is a steering-rules kit, not a sandbox. Safety still depends on OpenCode agent permissions and on the main agent honouring the gates.
- The local worker is treated as a fast, narrow implementer: if a unit cannot be described in ≤120 words and ≤2 files, split it before dispatching.
- The main agent should not bulk-edit product code while a unit is active. If no subagent can be dispatched at all, the skill defines an inline fallback under the same unit ledger and evidence rules.
- `quick` and `express` intentionally skip design and the adversary unless risk triggers apply; use `standard` or `--review` for work where mistakes are expensive.
- No auto-commit, auto-push, or auto-deploy. Release steps run only when you ask and confirm them.
- Artifact quality depends on the spec; the adversary returns `SPEC_UNDERSPECIFIED` rather than guessing when the contract is too vague to test.

## Attribution

Methodology and terminology are adapted from [awslabs/aidlc-workflows](https://github.com/awslabs/aidlc-workflows) (MIT-0). This is an independent, unaffiliated lightweight implementation for OpenCode.
