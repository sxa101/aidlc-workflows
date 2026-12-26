#!/usr/bin/env node

import { copyFile, mkdir, readdir, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const usage = `Usage: node install.mjs [options]

Options:
  --dest <dir>  Install into <dir>
  --dry-run     Show what would be installed without copying
  -h, --help    Show this help
`;

function defaultDestination() {
  if (process.env.OPENCODE_CONFIG_DIR) return process.env.OPENCODE_CONFIG_DIR;
  if (process.env.XDG_CONFIG_HOME) return join(process.env.XDG_CONFIG_HOME, 'opencode');
  return join(homedir(), '.config', 'opencode');
}

function destinationPath(destinationRoot, relativePath) {
  return join(destinationRoot, ...relativePath.split('/'));
}

async function requireFile(source, relativePath) {
  let stats;
  try {
    stats = await stat(source);
  } catch (error) {
    if (error.code === 'ENOENT') {
      throw new Error(`Required source file is missing: ${relativePath} (${source})`);
    }
    throw new Error(`Cannot access required source file ${relativePath}: ${error.message}`);
  }
  if (!stats.isFile()) {
    throw new Error(`Required source is not a file: ${relativePath} (${source})`);
  }
}

async function requireDirectory(source, relativePath) {
  let stats;
  try {
    stats = await stat(source);
  } catch (error) {
    if (error.code === 'ENOENT') {
      throw new Error(`Required source directory is missing: ${relativePath} (${source})`);
    }
    throw new Error(`Cannot access required source directory ${relativePath}: ${error.message}`);
  }
  if (!stats.isDirectory()) {
    throw new Error(`Required source is not a directory: ${relativePath} (${source})`);
  }
}

async function collectSkills(sourceDirectory, relativeDirectory, files, directories) {
  let entries;
  try {
    entries = await readdir(sourceDirectory, { withFileTypes: true });
  } catch (error) {
    throw new Error(`Cannot read required source directory ${relativeDirectory}: ${error.message}`);
  }

  entries.sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    const source = join(sourceDirectory, entry.name);
    const relativePath = `${relativeDirectory}/${entry.name}`;
    if (entry.isDirectory()) {
      directories.add(relativePath);
      await collectSkills(source, relativePath, files, directories);
    } else if (entry.isFile()) {
      files.push({ source, relativePath });
    } else {
      // Follow symbolic links to regular files and directories.
      let stats;
      try {
        stats = await stat(source);
      } catch (error) {
        throw new Error(`Cannot access source entry ${relativePath}: ${error.message}`);
      }
      if (stats.isDirectory()) {
        directories.add(relativePath);
        await collectSkills(source, relativePath, files, directories);
      } else if (stats.isFile()) {
        files.push({ source, relativePath });
      } else {
        throw new Error(`Unsupported source entry: ${relativePath} (${source})`);
      }
    }
  }
}

async function main() {
  const args = process.argv.slice(2);
  let destination;
  let dryRun = false;

  for (let index = 0; index < args.length; index += 1) {
    const argument = args[index];
    if (argument === '--help' || argument === '-h') {
      process.stdout.write(usage);
      return;
    }
    if (argument === '--dry-run') {
      dryRun = true;
      continue;
    }
    if (argument === '--dest') {
      const value = args[index + 1];
      if (value === undefined || value.startsWith('-')) {
        throw new Error('--dest requires a directory');
      }
      destination = value;
      index += 1;
      continue;
    }
    if (argument.startsWith('-')) {
      throw new Error(`Unknown flag: ${argument}`);
    }
    throw new Error(`Unexpected argument: ${argument}`);
  }

  const destinationRoot = resolve(destination || defaultDestination());
  const files = [];
  const directories = new Set(['skills/aidlc-lite']);

  const commandSource = join(root, 'commands', 'aidlc.md');
  await requireFile(commandSource, 'commands/aidlc.md');
  files.push({ source: commandSource, relativePath: 'commands/aidlc.md' });

  const skillsSource = join(root, 'skills', 'aidlc-lite');
  await requireDirectory(skillsSource, 'skills/aidlc-lite');
  await collectSkills(skillsSource, 'skills/aidlc-lite', files, directories);

  const scriptSource = join(root, 'scripts', 'aidlc-lite.mjs');
  await requireFile(scriptSource, 'scripts/aidlc-lite.mjs');
  files.push({ source: scriptSource, relativePath: 'scripts/aidlc-lite.mjs' });

  files.sort((a, b) => a.relativePath.localeCompare(b.relativePath));

  if (!dryRun) {
    await mkdir(destinationRoot, { recursive: true });
    for (const relativePath of directories) {
      await mkdir(destinationPath(destinationRoot, relativePath), { recursive: true });
    }
  }

  for (const { source, relativePath } of files) {
    const target = destinationPath(destinationRoot, relativePath);
    if (!dryRun) {
      await mkdir(dirname(target), { recursive: true });
      if (resolve(source) !== resolve(target)) await copyFile(source, target);
    }
    process.stdout.write(`${dryRun ? 'would install' : 'installed'} ${relativePath} -> ${target}\n`);
  }

  if (dryRun) {
    process.stdout.write(`Dry run: ${files.length} files would be installed to ${destinationRoot}.\n`);
  } else {
    process.stdout.write(`AI-DLC Lite installed to ${destinationRoot} (${files.length} files).\n`);
  }
}

main().catch((error) => {
  process.stderr.write(`Error: ${error.message}\n`);
  process.exitCode = 1;
});
