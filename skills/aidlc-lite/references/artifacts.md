# Artifact templates

Write artifacts in `R` (the intent record dir from `$LITE status`) with the file write tool. Keep them short: they are working contracts for the next agent, not reports. Delete nothing; update in place when scope changes.

## intent.md (standard only, ≤1 page)

```markdown
# Intent — <title>
## Problem
<who hurts, today's behavior, why now>
## Users and goals
- <user>: <goal>
## Success measures
- <observable outcome>
## Non-goals
- <explicitly out>
## Constraints and assumptions
- <deadline/stack/compat/compliance> | Assumption: <what we assume, impact if wrong>
## Open questions
- <only genuine blockers; "none" otherwise>
```

Ask only questions whose answer changes the design or scope; everything else becomes a recorded assumption.

## recon.md (≤1 page)

```markdown
# Recon — <title>
## Stack and commands
- Build: `<cmd>` | Test: `<cmd>` | Lint/typecheck: `<cmd>`
## Entry points and relevant files
- `path` — why it matters
## Conventions
- <patterns to follow; test layout/framework>
## Test setup
- <runner, config, how to run one test>
## Risks / unknowns
- <existing failures, flaky areas, missing tooling>
```

## spec.md (all routes; quick ≤30 lines)

```markdown
# Spec — <title>
## Goal
<one or two sentences>
## In scope
- ...
## Out of scope
- ...
## Acceptance criteria
- AC1: <observable, testable behavior> — check: `<test or command>`
- AC2: ...
## Interfaces and data changes
- <public API/CLI/flags/schema/files; "none" if internal>
## Assumptions and risks
- Assumption: ... | Risk: ... → mitigation
## Verification commands
- `<full test command>`
- `<typecheck/lint/build command, if configured>`
```

For `quick`, replace separate sections as needed but keep Goal, ACs with checks, and Verification commands. Units go in a short `## Units` list and are added with `$LITE unit add`.

## design.md (standard only, ≤1 page)

```markdown
# Design — <title>
## Approach
<2–4 sentences>
## Components and data flow
- <component> — responsibility; input → output
## Interfaces
- <signatures/routes/CLI flags/schema>
## Key decisions
- D1: <decision> — why: <reason>; alternative rejected: <alt>
## Failure handling and rollback
- <failure mode> → <behavior> | rollback: <how>
## Test strategy
- <unit/integration/E2E split and what is deliberately untested>
```

## plan.md (express/standard; quick sketch in spec)

```markdown
# Plan — <title>
## Strategy
<1–3 sentences: order and why the first slice is runnable>
## Units
### u1 — <title>
- Files: `path/a`, `path/b` (max 2)
- Change: <specific edits and tests>
- Verify: `<exact command>`
- Depends on: none
### u2 — <title>
- Files: ...
- Change: ...
- Verify: `...`
- Depends on: u1
## Coverage
- AC1 → u1 (test name), AC2 → u2 ...
## Risks / checkpoints
- <risk → what to check after which unit>
```

Every unit must be executable by one Strata worker from a ≤120-word brief: if it cannot be described without reading more than two files, split it. Register each unit with `$LITE unit add` using the same id, files, and verify command.

## verify.md (all routes)

```markdown
# Verify — <title>
## Commands
| Command | Exit | Key output |
|---|---|---|
| `<cmd>` | 0 | <tail or counts> |
## Acceptance criteria
| AC | Evidence (test/command) | Result |
|---|---|---|
| AC1 | `<test name>` via `<cmd>` | pass |
| AC2 | manual: <check performed> | pass |
## Adversary
- Result: <n findings, n valid fixed, n dismissed (why)> | skipped: <reason> | waived by user
- Tests added: `<paths>` (or none)
## Residual risks / follow-ups
- <only real ones; "none" otherwise>
```

Rules: every AC row must cite evidence produced in this session; a manual check names what was run and what was observed. Any fail or missing evidence means the stage cannot advance.

## release.md (only when release is enabled)

```markdown
# Release — <title>
## Preconditions
- [ ] Verification green (`verify.md`) | [ ] User asked to release
## Build and package
- `<cmd>` → artifact/location
## Config and secrets (names only, never values)
- <env var/config key> — set where/how; never commit
## Migration and rollback
- Forward: <steps or "none"> | Rollback: <steps or "n/a">
## Deploy steps
- <exact commands; mark steps needing explicit user confirmation>
## Post-release checks
- <health check, smoke test, logs/metrics to watch>
## Owner / follow-up
- <who watches what, or "none">
```

Never paste secret values into artifacts. Ask before running any step that changes shared state (deploy, push, migration, publish).

## Audit and decisions

The script records state transitions in `audit.md`. Use `$LITE log` for things a future reader would need:

- `$LITE log decision "<what was decided and why>"` — route choice, assumptions that shaped the spec, plan changes, dismissed adversary findings.
- `$LITE log note "<fact>"` — environment limits, pre-existing failures, user preferences.
- Never log secrets, tokens, or full `.env` contents.
