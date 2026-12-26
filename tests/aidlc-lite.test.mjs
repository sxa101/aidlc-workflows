import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('../scripts/aidlc-lite.mjs', import.meta.url));

function makeRoot(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aidlc-lite-test-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
}

function invoke(cwd, args) {
  return spawnSync(process.execPath, [script, ...args], { cwd, encoding: 'utf8' });
}

function ok(cwd, args) {
  const result = invoke(cwd, args);
  assert.equal(result.status, 0, `command failed: ${args.join(' ')}\n${result.stderr}\n${result.stdout}`);
  return result;
}

function bad(cwd, args) {
  const result = invoke(cwd, args);
  assert.equal(result.status, 1, `command unexpectedly succeeded: ${args.join(' ')}\n${result.stdout}`);
  assert.match(result.stderr, /^aidlc-lite: /);
  return result;
}

function readState(root, id) {
  return JSON.parse(fs.readFileSync(path.join(root, '.aidlc-lite', 'intents', id, 'state.json'), 'utf8'));
}

function readAudit(root, id) {
  return fs.readFileSync(path.join(root, '.aidlc-lite', 'intents', id, 'audit.md'), 'utf8');
}

function initQuick(root, slug, extra = []) {
  return ok(root, ['init', '--route', 'quick', '--slug', slug, ...extra]);
}

function initStandard(root, slug) {
  return ok(root, ['init', '--route', 'standard', '--slug', slug]);
}

function advanceQuickToSpec(root) {
  ok(root, ['advance', 'recon']);
}

function advanceStandardToPlan(root) {
  for (const stage of ['frame', 'recon', 'spec', 'design']) ok(root, ['advance', stage]);
}

test('1. express init, status, files, audit, and JSON', (t) => {
  const root = makeRoot(t);
  const result = ok(root, ['init', '--slug', 'express-demo', '--title', '  Express demo  ']);
  const id = result.stdout.match(/Created intent (\S+)/)[1];
  assert.match(result.stdout, /Created intent .* \(express\) in /);
  assert.match(result.stdout, /Next: recon/);
  const state = readState(root, id);
  assert.equal(state.route, 'express');
  assert.equal(state.title, 'Express demo');
  assert.equal(state.status, 'active');
  assert.equal(state.stages.recon.status, 'active');
  for (const stage of ['frame', 'design', 'release']) {
    assert.deepEqual(state.stages[stage], { status: 'skipped', reason: 'route default' });
  }
  assert.equal(state.gate.plan.status, 'none');
  assert.deepEqual(state.units, []);
  assert.ok(fs.existsSync(path.join(root, '.aidlc-lite', 'intents', id, 'state.json')));
  assert.ok(fs.existsSync(path.join(root, '.aidlc-lite', 'intents', id, 'audit.md')));
  assert.equal(fs.readFileSync(path.join(root, '.aidlc-lite', 'active'), 'utf8').trim(), id);
  assert.match(readAudit(root, id), new RegExp(`^# AI-DLC Lite audit - ${id}\\n\\n`));
  assert.match(readAudit(root, id), /\[init\]/);
  const human = ok(root, ['status']).stdout;
  assert.match(human, new RegExp(`Intent: ${id} \\| route: express \\| status: active`));
  assert.match(human, /Stages: frame=skipped recon=active spec=todo design=skipped plan=todo build=todo verify=todo release=skipped/);
  assert.match(human, /Plan gate: none \(rounds 0\)/);
  assert.match(human, /Units: 0 total \| 0 done \| 0 in progress \| 0 pending/);
  assert.match(human, /Next: recon/);
  const json = JSON.parse(ok(root, ['status', '--json']).stdout);
  assert.equal(json.id, id);
  assert.equal(json.route, 'express');
});

test('2. quick and standard route defaults, including --release', (t) => {
  const root = makeRoot(t);
  const quick = ok(root, ['init', '--route', 'quick', '--slug', 'quick-route']).stdout;
  const quickId = quick.match(/Created intent (\S+)/)[1];
  const quickState = readState(root, quickId);
  assert.equal(quickState.stages.recon.status, 'active');
  for (const stage of ['frame', 'design', 'plan', 'release']) {
    assert.equal(quickState.stages[stage].status, 'skipped');
    assert.equal(quickState.stages[stage].reason, 'route default');
  }
  assert.equal(quickState.gate.plan.status, 'not_required');

  const standard = ok(root, ['init', '--route', 'standard', '--slug', 'standard-route']).stdout;
  const standardId = standard.match(/Created intent (\S+)/)[1];
  const standardState = readState(root, standardId);
  assert.equal(standardState.stages.frame.status, 'active');
  for (const stage of ['recon', 'spec', 'design', 'plan', 'build', 'verify']) {
    assert.equal(standardState.stages[stage].status, 'todo');
  }
  assert.equal(standardState.stages.release.status, 'skipped');

  const withRelease = ok(root, ['init', '--route', 'standard', '--slug', 'standard-release', '--release']).stdout;
  const releaseId = withRelease.match(/Created intent (\S+)/)[1];
  assert.equal(readState(root, releaseId).stages.release.status, 'todo');
});

test('3. slug/title derivation, collisions, use, --all, and no-intent status', (t) => {
  const root = makeRoot(t);
  assert.equal(ok(root, ['status']).stdout, 'No active intent.\n');
  assert.deepEqual(JSON.parse(ok(root, ['status', '--json']).stdout), { active: null });
  const first = ok(root, ['init', '--title', '  Add login  ']).stdout;
  const firstId = first.match(/Created intent (\S+)/)[1];
  assert.match(firstId, /-add-login$/);
  assert.equal(readState(root, firstId).title, 'Add login');
  const second = ok(root, ['init', '--title', 'Add login']).stdout;
  const secondId = second.match(/Created intent (\S+)/)[1];
  assert.match(secondId, /-add-login-2$/);
  assert.equal(ok(root, ['use', firstId]).stdout, `Active intent: ${firstId}\n`);
  assert.equal(fs.readFileSync(path.join(root, '.aidlc-lite', 'active'), 'utf8').trim(), firstId);
  const all = JSON.parse(ok(root, ['status', '--all', '--json']).stdout);
  assert.equal(all.length, 2);
  assert.deepEqual(new Set(all.map((entry) => entry.id)), new Set([firstId, secondId]));
  const allHuman = ok(root, ['status', '--all']).stdout;
  assert.match(allHuman, new RegExp(`${firstId}  express  active  recon  Add login`));
  assert.match(allHuman, new RegExp(`${secondId}  express  active  recon  Add login`));
  const rooted = JSON.parse(ok(root, ['status', '--root', root, '--json']).stdout);
  assert.equal(rooted.id, firstId);
});

test('4. gate lifecycle, build blocking, waiver, and not_required', (t) => {
  const root = makeRoot(t);
  const id = initStandard(root, 'gate-flow').stdout.match(/Created intent (\S+)/)[1];
  advanceStandardToPlan(root);
  ok(root, ['unit', 'add', 'u1']);
  ok(root, ['gate', 'open', 'plan', '--note', 'review']);
  ok(root, ['gate', 'reject', 'plan', '--note', 'not ready']);
  assert.equal(readState(root, id).gate.plan.status, 'rejected');
  assert.equal(readState(root, id).gate.plan.rounds, 1);
  bad(root, ['advance', 'plan']);
  ok(root, ['gate', 'open', 'plan']);
  ok(root, ['gate', 'approve', 'plan']);
  ok(root, ['advance', 'plan']);
  assert.equal(activeStageForTest(readState(root, id)), 'build');
  ok(root, ['gate', 'open', 'plan']);
  bad(root, ['unit', 'start', 'u1']);
  ok(root, ['gate', 'approve', 'plan']);
  ok(root, ['unit', 'start', 'u1']);
  ok(root, ['unit', 'result', 'u1', 'pass']);
  ok(root, ['advance', 'build']);
  ok(root, ['advance', 'verify']);
  assert.equal(readState(root, id).status, 'completed');

  const waivedId = initStandard(root, 'gate-waive').stdout.match(/Created intent (\S+)/)[1];
  advanceStandardToPlan(root);
  ok(root, ['gate', 'open', 'plan']);
  ok(root, ['gate', 'waive', 'plan', '--note', 'user approved waiver']);
  assert.equal(readState(root, waivedId).gate.plan.status, 'waived');
  ok(root, ['advance', 'plan']);

  const quickId = initQuick(root, 'gate-not-required').stdout.match(/Created intent (\S+)/)[1];
  bad(root, ['gate', 'open', 'plan']);
  assert.equal(readState(root, quickId).gate.plan.status, 'not_required');
});

function activeStageForTest(state) {
  return Object.keys(state.stages).find((stage) => state.stages[stage].status === 'active') ?? null;
}

test('5. unit CRUD, validation, concurrency cap, and build gate', (t) => {
  const root = makeRoot(t);
  const id = initQuick(root, 'units').stdout.match(/Created intent (\S+)/)[1];
  bad(root, ['unit', 'add', 'u1']);
  advanceQuickToSpec(root);
  ok(root, ['unit', 'add', 'u1', '--title', 'First', '--files', ' a.ts, ,b.ts ', '--verify', 'npm test -- a']);
  bad(root, ['unit', 'add', 'u1']);
  bad(root, ['unit', 'add', 'bad id']);
  ok(root, ['unit', 'add', 'u2']);
  ok(root, ['unit', 'add', 'u3']);
  ok(root, ['unit', 'update', 'u1', '--title', 'Updated', '--files', 'c.ts,d.ts', '--verify', 'npm run check']);
  bad(root, ['unit', 'update', 'u1']);
  const updated = readState(root, id).units.find((unit) => unit.id === 'u1');
  assert.equal(updated.title, 'Updated');
  assert.deepEqual(updated.files, ['c.ts', 'd.ts']);
  assert.equal(updated.verify, 'npm run check');
  ok(root, ['unit', 'remove', 'u2']);
  assert.equal(readState(root, id).units.some((unit) => unit.id === 'u2'), false);
  ok(root, ['advance', 'spec']);
  bad(root, ['advance', 'build']);
  ok(root, ['unit', 'start', 'u1']);
  ok(root, ['unit', 'start', 'u3']);
  ok(root, ['unit', 'add', 'u4']);
  bad(root, ['unit', 'start', 'u4']);
  ok(root, ['unit', 'result', 'u1', 'pass']);
  ok(root, ['unit', 'result', 'u3', 'pass']);
  ok(root, ['unit', 'start', 'u4']);
  const passed = ok(root, ['unit', 'result', 'u4', 'pass']).stdout;
  assert.match(passed, /All units done/);
  ok(root, ['advance', 'build']);
  assert.equal(activeStageForTest(readState(root, id)), 'verify');
});

test('6. failed attempts, worker cap, escalation, and passing', (t) => {
  const root = makeRoot(t);
  const id = initQuick(root, 'attempts').stdout.match(/Created intent (\S+)/)[1];
  advanceQuickToSpec(root);
  ok(root, ['unit', 'add', 'u1']);
  ok(root, ['advance', 'spec']);
  ok(root, ['unit', 'start', 'u1']);
  assert.match(ok(root, ['unit', 'result', 'u1', 'fail', '--note', 'first']).stdout, /Retry once with a narrower brief/);
  ok(root, ['unit', 'start', 'u1']);
  assert.match(ok(root, ['unit', 'result', 'u1', 'fail', '--note', 'second']).stdout, /Worker cap reached/);
  bad(root, ['unit', 'start', 'u1']);
  ok(root, ['unit', 'start', 'u1', '--agent', 'escalation']);
  let unit = readState(root, id).units[0];
  assert.equal(unit.escalated, true);
  assert.equal(unit.agent, 'escalation');
  assert.equal(unit.attempts, 3);
  assert.match(ok(root, ['unit', 'result', 'u1', 'fail']).stdout, /Escalation failed; ask the user/);
  bad(root, ['unit', 'start', 'u1']);
  ok(root, ['unit', 'start', 'u1', '--agent', 'escalation']);
  assert.match(ok(root, ['unit', 'result', 'u1', 'pass', '--note', 'fixed']).stdout, /Unit u1 passed/);
  unit = readState(root, id).units[0];
  assert.equal(unit.status, 'done');
  assert.equal(unit.lastNote, 'fixed');
  assert.equal(unit.attempts, 4);
});

test('7. verify fix units and completion clear the active pointer', (t) => {
  const root = makeRoot(t);
  const id = initQuick(root, 'verify-fix').stdout.match(/Created intent (\S+)/)[1];
  advanceQuickToSpec(root);
  ok(root, ['unit', 'add', 'original']);
  ok(root, ['advance', 'spec']);
  ok(root, ['unit', 'start', 'original']);
  ok(root, ['unit', 'result', 'original', 'pass']);
  ok(root, ['advance', 'build']);
  assert.equal(activeStageForTest(readState(root, id)), 'verify');
  ok(root, ['unit', 'add', 'fix', '--title', 'Fix verification']);
  ok(root, ['unit', 'start', 'fix']);
  ok(root, ['unit', 'result', 'fix', 'pass']);
  assert.match(ok(root, ['advance', 'verify']).stdout, /Intent completed/);
  const state = readState(root, id);
  assert.equal(state.status, 'completed');
  assert.ok(state.completedAt);
  assert.equal(fs.readFileSync(path.join(root, '.aidlc-lite', 'active'), 'utf8').trim(), '');
  assert.match(ok(root, ['status', '--intent', id]).stdout, /Next: none \(completed\)/);
  bad(root, ['unit', 'add', 'later']);
  bad(root, ['advance', 'verify']);
  bad(root, ['log', 'note', 'too late']);
});

test('8a. skip validation and enable/skip release', (t) => {
  const root = makeRoot(t);
  const id = ok(root, ['init', '--route', 'standard', '--slug', 'skip-rules']).stdout.match(/Created intent (\S+)/)[1];
  bad(root, ['skip', 'recon']);
  bad(root, ['skip', 'spec', '--reason', 'not allowed']);
  bad(root, ['skip', 'build', '--reason', 'not allowed']);
  ok(root, ['skip', 'design', '--reason', 'not needed']);
  assert.deepEqual(readState(root, id).stages.design, { status: 'skipped', reason: 'not needed' });
  ok(root, ['advance', 'frame']);
  ok(root, ['skip', 'recon', '--reason', 'not needed']);
  assert.equal(activeStageForTest(readState(root, id)), 'spec');
  ok(root, ['enable', 'release']);
  assert.deepEqual(readState(root, id).stages.release, { status: 'todo' });
  bad(root, ['enable', 'release']);
  ok(root, ['skip', 'release', '--reason', 'not needed']);
  assert.equal(readState(root, id).stages.release.status, 'skipped');
});

test('8b. --release and enabled release both advance through release to completion', (t) => {
  for (const enabled of [false, true]) {
    const root = makeRoot(t);
    const slug = enabled ? 'enable-release' : 'with-release';
    const args = ['init', '--route', 'quick', '--slug', slug];
    if (!enabled) args.push('--release');
    const id = ok(root, args).stdout.match(/Created intent (\S+)/)[1];
    if (enabled) ok(root, ['enable', 'release']);
    advanceQuickToSpec(root);
    ok(root, ['unit', 'add', 'u1']);
    ok(root, ['advance', 'spec']);
    ok(root, ['unit', 'start', 'u1']);
    ok(root, ['unit', 'result', 'u1', 'pass']);
    ok(root, ['advance', 'build']);
    ok(root, ['advance', 'verify']);
    assert.equal(activeStageForTest(readState(root, id)), 'release');
    ok(root, ['advance', 'release']);
    assert.equal(readState(root, id).status, 'completed');
  }
});

test('9. log collapsing, no-active status, and command/option errors', (t) => {
  const root = makeRoot(t);
  assert.equal(ok(root, ['status']).stdout, 'No active intent.\n');
  const id = initQuick(root, 'logging').stdout.match(/Created intent (\S+)/)[1];
  const before = readState(root, id).updatedAt;
  const logged = ok(root, ['log', 'deploy', 'first\nsecond', 'third']);
  assert.equal(logged.stdout, '');
  assert.match(readAudit(root, id), /\[deploy\] first second third/);
  assert.notEqual(readState(root, id).updatedAt, before);
  bad(root, ['log', 'bad kind', 'message']);
  bad(root, ['log', 'deploy']);
  bad(root, ['unknown-command']);
  bad(root, ['status', '--unknown-option']);
  bad(root, ['init', '--unknown-option']);
});
