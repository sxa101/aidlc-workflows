#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';

const STAGES = ['frame', 'recon', 'spec', 'design', 'plan', 'build', 'verify', 'release'];
const ROUTES = new Set(['quick', 'express', 'standard']);
const UNIT_ID = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const LOG_KIND = /^[A-Za-z0-9_-]+$/;

class CliError extends Error {}

function fail(message) {
  throw new CliError(message);
}

function isoNow() {
  return new Date().toISOString();
}

function collapseNewlines(value) {
  return String(value).replace(/[\r\n]+/g, ' ');
}

function slugify(value) {
  const slug = String(value ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/g, '');
  return slug || 'intent';
}

function localDateId() {
  const date = new Date();
  const pad = (number) => String(number).padStart(2, '0');
  return `${pad(date.getFullYear() % 100)}${pad(date.getMonth() + 1)}${pad(date.getDate())}`;
}

function baseDirectory(cwd, root) {
  return path.resolve(cwd, root === undefined ? '.' : root);
}

function hasStateDirectory(directory) {
  const stateDirectory = path.join(directory, '.aidlc-lite');
  try {
    return fs.statSync(stateDirectory).isDirectory();
  } catch {
    return false;
  }
}

function findProjectRoot(base, forInit = false) {
  let current = base;
  while (true) {
    if (hasStateDirectory(current)) return current;
    const parent = path.dirname(current);
    if (parent === current) break;
    current = parent;
  }
  if (forInit) return base;
  fail('no .aidlc-lite directory found');
}

function stateDirectory(root) {
  return path.join(root, '.aidlc-lite');
}

function intentsDirectory(root) {
  return path.join(stateDirectory(root), 'intents');
}

function intentDirectory(root, id) {
  return path.join(intentsDirectory(root), id);
}

function activePath(root) {
  return path.join(stateDirectory(root), 'active');
}

function safeIntentId(id) {
  return typeof id === 'string' && id.length > 0 && id !== '.' && id !== '..' &&
    path.basename(id) === id && !id.includes('/') && !id.includes('\\');
}

function readIntent(root, id) {
  if (!safeIntentId(id)) return null;
  const directory = intentDirectory(root, id);
  const filename = path.join(directory, 'state.json');
  if (!fs.existsSync(filename)) return null;
  return JSON.parse(fs.readFileSync(filename, 'utf8'));
}

function requireIntent(root, id) {
  const state = readIntent(root, id);
  if (!state) fail(`Intent not found: ${id}`);
  return state;
}

function listIntentIds(root) {
  const directory = intentsDirectory(root);
  if (!fs.existsSync(directory)) return [];
  return fs.readdirSync(directory, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
}

function listStates(root) {
  const states = [];
  for (const id of listIntentIds(root)) {
    try {
      const state = readIntent(root, id);
      if (state) states.push({ id, state });
    } catch {
      // A malformed intent is not a usable active intent.
    }
  }
  return states;
}

function readActiveId(root) {
  try {
    return fs.readFileSync(activePath(root), 'utf8').trim() || null;
  } catch {
    return null;
  }
}

function writeActiveId(root, id) {
  fs.writeFileSync(activePath(root), id ? `${id}\n` : '');
}

function findActiveIntent(root) {
  const pointer = readActiveId(root);
  if (pointer) {
    try {
      const state = readIntent(root, pointer);
      if (state && state.status === 'active') return { id: pointer, state };
    } catch {
      // Fall through to the most recently updated active intent.
    }
  }
  const active = listStates(root)
    .filter((entry) => entry.state.status === 'active')
    .sort((a, b) => {
      const byDate = String(b.state.updatedAt ?? '').localeCompare(String(a.state.updatedAt ?? ''));
      return byDate || a.id.localeCompare(b.id);
    });
  return active[0] ?? null;
}

function requireActiveIntent(root) {
  const found = findActiveIntent(root);
  if (!found) fail('No active intent.');
  return found;
}

function saveState(root, id, state) {
  state.updatedAt = isoNow();
  fs.writeFileSync(path.join(intentDirectory(root, id), 'state.json'), `${JSON.stringify(state, null, 2)}\n`);
}

function appendAudit(root, id, kind, message) {
  const filename = path.join(intentDirectory(root, id), 'audit.md');
  const entry = `- ${isoNow()} [${kind}] ${collapseNewlines(message)}\n`;
  fs.appendFileSync(filename, entry);
}

function activeStage(state) {
  return STAGES.find((stage) => state.stages[stage]?.status === 'active') ?? null;
}

function nextTodoStage(state, stage) {
  const index = STAGES.indexOf(stage);
  for (let i = index + 1; i < STAGES.length; i += 1) {
    if (state.stages[STAGES[i]]?.status === 'todo') return STAGES[i];
  }
  return null;
}

function clearActivePointerIfNeeded(root, id) {
  if (readActiveId(root) === id) writeActiveId(root, '');
}

function completeIntent(root, id, state) {
  state.status = 'completed';
  state.completedAt = isoNow();
  clearActivePointerIfNeeded(root, id);
  appendAudit(root, id, 'intent', 'completed');
}

function nextOutput(state) {
  if (state.status === 'completed') return 'Intent completed.';
  const next = activeStage(state);
  return next ? `Next: ${next}` : 'Next: none';
}

function makeInitialState(id, title, route, includeRelease) {
  const timestamp = isoNow();
  const defaultSkipped = new Set();
  if (route === 'quick') {
    defaultSkipped.add('frame');
    defaultSkipped.add('design');
    defaultSkipped.add('plan');
  } else if (route === 'express') {
    defaultSkipped.add('frame');
    defaultSkipped.add('design');
  }
  if (!includeRelease) defaultSkipped.add('release');

  const stages = {};
  for (const stage of STAGES) {
    stages[stage] = defaultSkipped.has(stage)
      ? { status: 'skipped', reason: 'route default' }
      : { status: 'todo' };
  }
  const first = STAGES.find((stage) => stages[stage].status === 'todo');
  if (first) stages[first].status = 'active';

  return {
    version: 1,
    id,
    title,
    route,
    status: 'active',
    createdAt: timestamp,
    updatedAt: timestamp,
    completedAt: null,
    stages,
    gate: {
      plan: {
        status: route === 'quick' ? 'not_required' : 'none',
        rounds: 0,
        note: '',
      },
    },
    units: [],
  };
}

function parseFiles(value) {
  return String(value).split(',').map((file) => file.trim()).filter(Boolean);
}

function printStatus(state) {
  const id = state.id;
  console.log(`Intent: ${id} | route: ${state.route} | status: ${state.status}`);
  console.log(`Title: ${state.title}`);
  console.log(`Stages: ${STAGES.map((stage) => `${stage}=${state.stages[stage].status}`).join(' ')}`);
  console.log(`Plan gate: ${state.gate.plan.status} (rounds ${state.gate.plan.rounds})`);
  const counts = { done: 0, in_progress: 0, pending: 0 };
  for (const unit of state.units) counts[unit.status] = (counts[unit.status] ?? 0) + 1;
  console.log(`Units: ${state.units.length} total | ${counts.done} done | ${counts.in_progress} in progress | ${counts.pending} pending`);
  for (const unit of state.units) {
    const agent = unit.agent || '-';
    const files = unit.files.length ? unit.files.join(',') : '-';
    const verify = unit.verify || '-';
    console.log(`  - ${unit.id} [${unit.status}] ${unit.title} | attempts=${unit.attempts} | agent=${agent} | files=${files} | verify=${verify}`);
  }
  console.log(state.status === 'completed' ? 'Next: none (completed)' : `Next: ${activeStage(state) ?? 'none'}`);
}

function extractGlobals(args) {
  let root;
  let help = false;
  const remaining = [];
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === '--root') {
      if (i + 1 >= args.length) fail('--root requires a directory');
      root = args[++i];
    } else if (arg.startsWith('--root=')) {
      root = arg.slice('--root='.length);
    } else if (arg === '--help' || arg === '-h') {
      help = true;
    } else {
      remaining.push(arg);
    }
  }
  return { root, help, remaining };
}

function parseOptions(args, definitions) {
  const positional = [];
  const options = {};
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === '--') {
      positional.push(...args.slice(i + 1));
      break;
    }
    if (arg.startsWith('--')) {
      const equals = arg.indexOf('=');
      const name = equals === -1 ? arg : arg.slice(0, equals);
      const definition = definitions[name];
      if (!definition) fail(`unknown option ${name}`);
      if (definition.boolean) {
        if (equals !== -1) fail(`unknown option ${name}`);
        options[name] = true;
      } else {
        let value;
        if (equals !== -1) {
          value = arg.slice(equals + 1);
        } else {
          if (i + 1 >= args.length) fail(`${name} requires a value`);
          value = args[++i];
        }
        options[name] = value;
      }
    } else if (arg.startsWith('-')) {
      fail(`unknown option ${arg}`);
    } else {
      positional.push(arg);
    }
  }
  return { positional, options };
}

function requirePositionals(positional, count, usage) {
  if (positional.length !== count) fail(`usage: ${usage}`);
}

function commandInit(root, args) {
  const { positional, options } = parseOptions(args, {
    '--route': {},
    '--title': {},
    '--slug': {},
    '--release': { boolean: true },
  });
  requirePositionals(positional, 0, 'init [--route quick|express|standard] [--title <text>] [--slug <slug>] [--release]');
  const route = options['--route'] ?? 'express';
  if (!ROUTES.has(route)) fail(`unknown route: ${route}`);
  const slugSource = options['--slug'] !== undefined
    ? options['--slug']
    : (options['--title'] !== undefined ? options['--title'] : 'intent');
  const slug = slugify(slugSource);
  const date = localDateId();
  const baseId = `${date}-${slug}`;
  let id = baseId;
  let suffix = 2;
  while (fs.existsSync(intentDirectory(root, id))) {
    id = `${baseId}-${suffix}`;
    suffix += 1;
  }
  const directory = intentDirectory(root, id);
  fs.mkdirSync(directory, { recursive: true });
  const suppliedTitle = options['--title'] === undefined ? '' : options['--title'].trim();
  const state = makeInitialState(id, suppliedTitle || id, route, Boolean(options['--release']));
  fs.writeFileSync(path.join(directory, 'state.json'), `${JSON.stringify(state, null, 2)}\n`);
  fs.writeFileSync(path.join(directory, 'audit.md'), `# AI-DLC Lite audit - ${id}\n\n`);
  writeActiveId(root, id);
  appendAudit(root, id, 'init', `route=${route}`);
  console.log(`Created intent ${id} (${route}) in ${directory}`);
  console.log(state.status === 'completed' ? 'Next: none (completed)' : `Next: ${activeStage(state) ?? 'none'}`);
}

function commandStatus(root, args) {
  const { positional, options } = parseOptions(args, {
    '--intent': {},
    '--all': { boolean: true },
    '--json': { boolean: true },
  });
  requirePositionals(positional, 0, 'status [--intent <id>] [--all] [--json]');
  const json = Boolean(options['--json']);
  if (options['--all']) {
    const states = listStates(root);
    if (json) {
      console.log(JSON.stringify(states.map((entry) => entry.state), null, 2));
    } else {
      for (const { id, state } of states) {
        console.log(`${id}  ${state.route}  ${state.status}  ${activeStage(state) ?? 'none'}  ${state.title}`);
      }
    }
    return;
  }
  if (options['--intent'] !== undefined) {
    const state = requireIntent(root, options['--intent']);
    if (json) console.log(JSON.stringify(state, null, 2));
    else printStatus(state);
    return;
  }
  const found = findActiveIntent(root);
  if (!found) {
    if (json) console.log(JSON.stringify({ active: null }));
    else console.log('No active intent.');
    return;
  }
  if (json) console.log(JSON.stringify(found.state, null, 2));
  else printStatus(found.state);
}

function commandUse(root, args) {
  const { positional } = parseOptions(args, {});
  requirePositionals(positional, 1, 'use <id>');
  const id = positional[0];
  const state = requireIntent(root, id);
  if (state.status !== 'active') fail(`Intent is not active: ${id}`);
  writeActiveId(root, id);
  console.log(`Active intent: ${id}`);
}

function gateIsClear(state) {
  return ['not_required', 'approved', 'waived'].includes(state.gate.plan.status);
}

function commandAdvance(root, args) {
  const { positional } = parseOptions(args, {});
  requirePositionals(positional, 1, 'advance <stage>');
  const stage = positional[0];
  if (!STAGES.includes(stage)) fail(`unknown stage: ${stage}`);
  const { id, state } = requireActiveIntent(root);
  if (activeStage(state) !== stage) fail(`Stage is not active: ${stage}`);
  if (stage === 'plan' && !['approved', 'waived'].includes(state.gate.plan.status)) {
    fail('Plan gate must be approved or waived.');
  }
  if (stage === 'build') {
    if (state.units.length === 0) fail('Build requires at least one unit.');
    if (state.units.some((unit) => unit.status !== 'done')) fail('Every unit must be done before build.');
    if (!gateIsClear(state)) fail('Plan gate must be clear or not required before build.');
  }
  if (stage === 'verify' && state.units.some((unit) => unit.status !== 'done')) {
    fail('Every unit must be done before verify.');
  }
  if (stage === 'verify' && !gateIsClear(state)) fail('Plan gate must be clear or not required before verify.');

  state.stages[stage] = { status: 'done' };
  const next = nextTodoStage(state, stage);
  if (next) {
    state.stages[next] = { status: 'active' };
  } else {
    state.status = 'completed';
    state.completedAt = isoNow();
    clearActivePointerIfNeeded(root, id);
  }
  saveState(root, id, state);
  appendAudit(root, id, 'stage', `${stage} done`);
  if (!next) appendAudit(root, id, 'intent', 'completed');
  console.log(next ? `Next: ${next}` : 'Intent completed.');
}

function commandSkip(root, args) {
  const { positional, options } = parseOptions(args, { '--reason': {} });
  requirePositionals(positional, 1, 'skip <stage> --reason <text>');
  const stage = positional[0];
  if (!['recon', 'design', 'release'].includes(stage)) fail(`Stage cannot be skipped: ${stage}`);
  if (options['--reason'] === undefined || !options['--reason'].trim()) fail('skip requires a non-empty --reason.');
  const reason = options['--reason'].trim();
  const { id, state } = requireActiveIntent(root);
  if (!['todo', 'active'].includes(state.stages[stage]?.status)) fail(`Stage cannot be skipped: ${stage}`);
  const wasActive = state.stages[stage].status === 'active';
  state.stages[stage] = { status: 'skipped', reason };
  let next = activeStage(state);
  if (wasActive) {
    const following = nextTodoStage(state, stage);
    if (following) {
      state.stages[following] = { status: 'active' };
      next = following;
    } else {
      state.status = 'completed';
      state.completedAt = isoNow();
      clearActivePointerIfNeeded(root, id);
      next = null;
    }
  }
  saveState(root, id, state);
  appendAudit(root, id, 'skip', `${stage} reason=${reason}`);
  if (state.status === 'completed') appendAudit(root, id, 'intent', 'completed');
  console.log(state.status === 'completed' ? 'Intent completed.' : `Next: ${next ?? 'none'}`);
}

function commandEnableRelease(root, args) {
  const { positional } = parseOptions(args, {});
  requirePositionals(positional, 1, 'enable release');
  if (positional[0] !== 'release') fail('usage: enable release');
  const { id, state } = requireActiveIntent(root);
  if (state.stages.release.status !== 'skipped') fail('Release is not skipped.');
  state.stages.release = { status: 'todo' };
  saveState(root, id, state);
  appendAudit(root, id, 'release', 'enabled');
  console.log('Release enabled.');
}

function commandGate(root, args) {
  const { positional, options } = parseOptions(args, { '--note': {} });
  requirePositionals(positional, 2, 'gate <open|approve|reject|waive> plan [--note <text>]');
  const [action, plan] = positional;
  if (!['open', 'approve', 'reject', 'waive'].includes(action) || plan !== 'plan') {
    fail('usage: gate <open|approve|reject|waive> plan [--note <text>]');
  }
  const { id, state } = requireActiveIntent(root);
  if (state.gate.plan.status === 'not_required') fail('Plan gate is not required for this route.');
  const current = state.gate.plan.status;
  if (action === 'open') {
    if (current === 'open') fail('Plan gate is already open.');
  } else if (current !== 'open') {
    fail(`Cannot ${action} plan gate from ${current}.`);
  }
  state.gate.plan.status = action === 'open' ? 'open' : `${action}d`;
  if (action === 'approve') state.gate.plan.status = 'approved';
  if (action === 'reject') {
    state.gate.plan.status = 'rejected';
    state.gate.plan.rounds += 1;
  }
  if (action === 'waive') state.gate.plan.status = 'waived';
  state.gate.plan.note = options['--note'] ?? '';
  saveState(root, id, state);
  appendAudit(root, id, 'gate', `plan ${action} note=${state.gate.plan.note}`);
  const confirmations = { open: 'opened', approve: 'approved', reject: 'rejected', waive: 'waived' };
  console.log(`Gate plan ${confirmations[action]}.`);
}

function requireUnit(state, id) {
  const unit = state.units.find((entry) => entry.id === id);
  if (!unit) fail(`Unit not found: ${id}`);
  return unit;
}

function commandUnit(root, args) {
  const action = args[0];
  if (!['add', 'update', 'remove', 'start', 'result'].includes(action)) fail('usage: unit <add|update|remove|start|result> ...');
  const rest = args.slice(1);
  if (action === 'add' || action === 'update') {
    const { positional, options } = parseOptions(rest, {
      '--title': {},
      '--files': {},
      '--verify': {},
    });
    requirePositionals(positional, 1, `unit ${action} <id> [--title <text>] [--files <csv>] [--verify <cmd>]`);
    const id = positional[0];
    const { id: intentId, state } = requireActiveIntent(root);
    const unit = state.units.find((entry) => entry.id === id);
    if (action === 'add') {
      if (!UNIT_ID.test(id)) fail(`Invalid unit id: ${id}`);
      if (unit) fail(`Unit already exists: ${id}`);
      if (!['spec', 'plan', 'build', 'verify'].includes(activeStage(state))) {
        fail('Units can only be added during spec, plan, build, or verify.');
      }
      const newUnit = {
        id,
        title: options['--title'] === undefined ? id : options['--title'].trim(),
        files: options['--files'] === undefined ? [] : parseFiles(options['--files']),
        verify: options['--verify'] ?? '',
        status: 'pending',
        attempts: 0,
        agent: null,
        escalated: false,
        lastNote: '',
      };
      state.units.push(newUnit);
      saveState(root, intentId, state);
      appendAudit(root, intentId, 'unit', `${id} added`);
      console.log(`Added unit ${id}.`);
      return;
    }
    if (!unit) fail(`Unit not found: ${id}`);
    if (unit.status !== 'pending') fail(`Unit cannot be updated: ${id}`);
    const supplied = ['--title', '--files', '--verify'].filter((name) => Object.hasOwn(options, name));
    if (supplied.length === 0) fail('unit update requires at least one option.');
    if (Object.hasOwn(options, '--title')) unit.title = options['--title'].trim();
    if (Object.hasOwn(options, '--files')) unit.files = parseFiles(options['--files']);
    if (Object.hasOwn(options, '--verify')) unit.verify = options['--verify'];
    saveState(root, intentId, state);
    appendAudit(root, intentId, 'unit', `${id} updated`);
    console.log(`Updated unit ${id}.`);
    return;
  }

  if (action === 'remove') {
    const { positional } = parseOptions(rest, {});
    requirePositionals(positional, 1, 'unit remove <id>');
    const id = positional[0];
    const { id: intentId, state } = requireActiveIntent(root);
    const unit = requireUnit(state, id);
    if (unit.status !== 'pending') fail(`Unit cannot be removed: ${id}`);
    state.units = state.units.filter((entry) => entry.id !== id);
    saveState(root, intentId, state);
    appendAudit(root, intentId, 'unit', `${id} removed`);
    console.log(`Removed unit ${id}.`);
    return;
  }

  if (action === 'start') {
    const { positional, options } = parseOptions(rest, { '--agent': {} });
    requirePositionals(positional, 1, 'unit start <id> [--agent worker|escalation]');
    const id = positional[0];
    const agent = options['--agent'] ?? 'worker';
    if (!['worker', 'escalation'].includes(agent)) fail(`Unknown agent: ${agent}`);
    const { id: intentId, state } = requireActiveIntent(root);
    if (!['build', 'verify'].includes(activeStage(state))) fail('Units can only start during build or verify.');
    if (!gateIsClear(state)) fail('Plan gate must be clear or not required before starting a unit.');
    const unit = requireUnit(state, id);
    if (unit.status === 'done') fail(`Unit is already done: ${id}`);
    if (unit.status === 'in_progress') fail(`Unit is already in progress: ${id}`);
    if (state.units.filter((entry) => entry.status === 'in_progress').length >= 2) {
      fail('At most 2 units may be in progress at once.');
    }
    if (unit.escalated && agent === 'worker') fail('Use --agent escalation for this unit.');
    if (unit.attempts >= 2 && !unit.escalated && agent === 'worker') {
      fail('Worker cap reached; use --agent escalation or ask the user.');
    }
    if (agent === 'escalation') unit.escalated = true;
    unit.status = 'in_progress';
    unit.agent = agent;
    unit.attempts += 1;
    saveState(root, intentId, state);
    appendAudit(root, intentId, 'unit', `${id} start agent=${agent} attempt=${unit.attempts}`);
    console.log(`Started ${id} with ${agent} (attempt ${unit.attempts}).`);
    return;
  }

  const { positional, options } = parseOptions(rest, { '--note': {} });
  requirePositionals(positional, 2, 'unit result <id> pass|fail [--note <text>]');
  const [id, result] = positional;
  if (!['pass', 'fail'].includes(result)) fail('Unit result must be pass or fail.');
  const { id: intentId, state } = requireActiveIntent(root);
  const unit = requireUnit(state, id);
  if (unit.status !== 'in_progress') fail(`Unit is not in progress: ${id}`);
  unit.lastNote = options['--note'] ?? '';
  if (result === 'pass') {
    unit.status = 'done';
    saveState(root, intentId, state);
    appendAudit(root, intentId, 'unit', `${id} passed note=${unit.lastNote}`);
    const allDone = state.units.every((entry) => entry.status === 'done');
    console.log(`Unit ${id} passed.${allDone ? ' All units done.' : ''}`);
  } else {
    unit.status = 'pending';
    saveState(root, intentId, state);
    appendAudit(root, intentId, 'unit', `${id} failed attempt=${unit.attempts} note=${unit.lastNote}`);
    let suffix = ' Retry once with a narrower brief.';
    if (unit.escalated) suffix = ' Escalation failed; ask the user.';
    else if (unit.attempts >= 2) suffix = ' Worker cap reached; escalate with --agent escalation or ask the user.';
    console.log(`Unit ${id} failed (attempt ${unit.attempts}).${suffix}`);
  }
}

function commandLog(root, args) {
  if (args.length < 2) fail('usage: log <kind> <message...>');
  const kind = args[0];
  if (!LOG_KIND.test(kind)) fail(`Invalid log kind: ${kind}`);
  const message = collapseNewlines(args.slice(1).join(' ')).trim();
  if (!message) fail('Log message must not be empty.');
  const { id, state } = requireActiveIntent(root);
  saveState(root, id, state);
  appendAudit(root, id, kind, message);
}

function printHelp() {
  console.log(`Usage: aidlc-lite [--root <dir>] <command> [options]
Commands:
  init [--route quick|express|standard] [--title <text>] [--slug <slug>] [--release]
  status [--intent <id>] [--all] [--json]
  use <id>
  advance <stage>
  skip <stage> --reason <text>
  enable release
  gate <open|approve|reject|waive> plan [--note <text>]
  unit add <id> [--title <text>] [--files <csv>] [--verify <cmd>]
  unit update <id> [--title <text>] [--files <csv>] [--verify <cmd>]
  unit remove <id>
  unit start <id> [--agent worker|escalation]
  unit result <id> pass|fail [--note <text>]
  log <kind> <message...>
  help
Global options: --root <dir>, --help, -h`);
}

function main() {
  const globals = extractGlobals(process.argv.slice(2));
  if (globals.help || globals.remaining[0] === 'help' || globals.remaining.length === 0) {
    printHelp();
    return;
  }
  const [command, ...args] = globals.remaining;
  const cwd = process.cwd();
  const base = baseDirectory(cwd, globals.root);
  const root = findProjectRoot(base, command === 'init' || command === 'status');
  switch (command) {
    case 'init': commandInit(root, args); break;
    case 'status': commandStatus(root, args); break;
    case 'use': commandUse(root, args); break;
    case 'advance': commandAdvance(root, args); break;
    case 'skip': commandSkip(root, args); break;
    case 'enable': commandEnableRelease(root, args); break;
    case 'gate': commandGate(root, args); break;
    case 'unit': commandUnit(root, args); break;
    case 'log': commandLog(root, args); break;
    default: fail(`unknown command: ${command}`);
  }
}

try {
  main();
} catch (error) {
  console.error(`aidlc-lite: ${error.message}`);
  process.exitCode = 1;
}
