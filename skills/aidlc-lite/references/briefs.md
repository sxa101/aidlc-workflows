# Briefs and gate prompts

Fill every `<...>` slot. Keep worker, recon, and escalation briefs **≤120 words**; paths do the heavy lifting. `R` = intent record dir from `$LITE status`.

## Recon (`explore`)

```
Objective: map this repo for a <route> intent (<one-line task>).
Read: repo root, build/test/lint config, entry points, files near <area>, existing tests. Stay read-only.
Return <=40 lines: stack; exact build/test/lint commands; entry points; relevant files (path + why); conventions; test setup; risks/unknowns.
```

Main turns the report into `R/recon.md` (≤1 page). Do not let `explore` dump whole files.

## Worker unit (`worker` — local Strata)

```
Objective: implement unit <u1>: <one sentence>.
Own (edit only): <file1>, <file2>.
Read: R/plan.md (unit <u1>), R/spec.md (AC1, AC3), R/recon.md (conventions). Do not read other files unless necessary.
Do: <change 1>; <change 2>. Add/adjust focused tests. No commits, pushes, installs, or .env reads. State assumptions. If the task needs more files/steps, stop and return NEEDS_SCOPE with one line why.
Verify: <exact command> (tail 30 lines).
Return <=12 lines: result, files changed, verify output tail, blockers.
```

- One fresh worker per unit; never reuse a worker session for another unit.
- Put shared context in the artifacts, not the brief. If a slot cannot be filled from the plan, fix the plan first.
- Retry after a failed attempt: same brief shape, add `Previous attempt failed: <exact failing line>. Narrow the change to <specific fix>.`
- Parallel workers only when units are independent, own disjoint files, and verify commands do not collide.

## Escalation unit (`escalation`)

Only after two failed worker attempts on the same unit, or when the user/main agrees the reasoning is beyond the worker tier.

```
Objective: finish unit <u1>: <one sentence>. Two worker attempts failed.
Own (edit only): <file1>, <file2>.
Read: R/plan.md (unit <u1>), R/spec.md (AC1, AC3), R/recon.md; the owned files and their direct dependencies.
Failure evidence: <attempt 1 + attempt 2 exact errors, <=6 lines>.
Do: find the root cause, make the smallest correct change, add focused tests. No commits, pushes, installs, or .env reads. If the fix needs a wider scope, return NEEDS_SCOPE with the plan change you recommend.
Verify: <exact command> (tail 30 lines).
Return <=12 lines: root cause, result, files changed, verify output tail, blockers.
```

If escalation fails, stop and ask the user; do not start another implementation round without direction.

## Adversary (`adversary` — spec-only tests)

Required for `standard`, and for any route with a risk trigger or `--review`. Run once, after full verification passes; then re-run fixes.

```
Objective: try to break intent <id> from its spec alone.
Inputs you may read: R/spec.md, the public surface named in R/plan.md, test-runner config, and the new test file(s) you own.
Do NOT read implementation files, existing tests, or git history. Do not edit product code or existing tests.
Own (create only): <exact new test path(s), following recon conventions>.
Work: write and run tests for empty/boundary/invalid input, error paths, repeated calls, ordering, authz, and cleanup where relevant. Use the project's existing test runner.
Return <=15 lines: one line per failure as `case | exact command | key output line`, plus the command + pass/fail counts you ran. If the spec lacks enough public detail to test, return `SPEC_UNDERSPECIFIED: <missing detail>` and write nothing. Do not fix or suggest patches.
```

- Main adjudicates findings: reproduce each valid failure, add a fix unit (`fix1`, `fix2`, …) during `verify`, and dismiss invalid/out-of-scope cases in `verify.md` with a reason.
- Re-run the failing adversary tests after fixes, then run the full verification suite once. Cap at two adversary rounds on the same issue, then ask the user.
- If the user explicitly declines the adversary, record `waived by user` in `verify.md`.

## Plan gate (`question` tool)

Post first (≤15 lines):

```
Plan ready — <id> (<route>)
Goal: <one line>
AC: <n> criteria in spec.md | Units: <n> (each ≤2 files)
| Unit | Change | Files | Verify |
| u1 | ... | ... | ... |
Decisions/risks: <1–3 lines>
Artifacts: R/spec.md, R/plan.md
```

Then call `question`:

```
header: Plan approval
question: Approve this plan and start the build? You can also request changes.
options: [Approve plan] [Request changes]
```

Hard stop after the question. Options do not include a waiver; if the user explicitly says to skip approval, record `gate waive plan --note "<their words>"`.

## Stop question (after worker cap + failed escalation, blocked access, or contradictory spec)

One `question` call, concrete options only, for example:
`header: Stop point` — `question: Unit u3 failed with the worker twice and with escalation. How do you want to proceed?` — options: `Narrow the scope`, `Try a different approach`, `Stop here`.
