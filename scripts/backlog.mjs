import { readdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const directory = '.scratch/france-job-map/issues';
const start = '<!-- backlog:start -->';
const end = '<!-- backlog:end -->';
const statuses = new Set([
  'in-progress', 'needs-triage', 'needs-info', 'ready-for-agent',
  'ready-for-human', 'resolved', 'wontfix',
]);

export function parseTicket(name, body) {
  const id = Number(name.match(/^(\d+)-/)?.[1]);
  const title = body.match(/^# (.+)$/m)?.[1];
  const field = (label) => body.match(
    new RegExp(`^(?:\\*\\*)?${label}:(?:\\*\\*)?\\s*(.+)$`, 'm'),
  )?.[1];
  const statusText = field('Status');
  const status = statusText?.match(/^[a-z-]+/)?.[0];
  const dependencies = field('Blocked by');
  const criteria = [...body.matchAll(/^- \[([ xX])\] (.+)$/gm)];
  const remaining = criteria.filter((criterion) => criterion[1] === ' ').length;
  if (!id || !title || !statuses.has(status) || !dependencies || !criteria.length) {
    throw new Error(`${name}: expected title, supported Status, Blocked by, and acceptance checklist`);
  }
  if (status === 'resolved' && remaining) {
    throw new Error(`${name}: resolved ticket still has ${remaining} unchecked criteria`);
  }
  return { id, name, title, status, statusText, dependencies, remaining, total: criteria.length };
}

const cell = (value) => value.replaceAll('|', '\\|');
const isClosed = (ticket) => ['resolved', 'wontfix'].includes(ticket.status);

export function renderSection(tickets) {
  const sorted = [...tickets].sort((a, b) => a.id - b.id);
  if (new Set(sorted.map((ticket) => ticket.id)).size !== sorted.length) {
    throw new Error('Duplicate implementation issue number');
  }
  const open = sorted.filter((ticket) => !isClosed(ticket));
  const closed = sorted.filter(isClosed);
  const lines = [
    `${open.length} open issues; ${open.reduce((sum, ticket) => sum + ticket.remaining, 0)} unchecked acceptance criteria; ${closed.length} closed issues.`,
    '',
    'Counts reflect recorded acceptance, not a fresh implementation audit. Follow each issue link for all remaining criteria and verification gaps.',
    '',
  ];
  for (const [heading, group] of [
    ['In progress', open.filter((ticket) => ticket.status === 'in-progress')],
    ['Pending', open.filter((ticket) => ticket.status !== 'in-progress')],
    ['Closed', closed],
  ]) {
    lines.push(`### ${heading}`, '');
    if (!group.length) {
      lines.push('None.', '');
      continue;
    }
    lines.push('| Issue | Status | Unchecked / total | Dependencies |', '| --- | --- | --- | --- |');
    for (const ticket of group) {
      lines.push(`| [${cell(ticket.title)}](${directory}/${ticket.name}) | ${cell(ticket.statusText)} | ${ticket.remaining} / ${ticket.total} | ${cell(ticket.dependencies)} |`);
    }
    lines.push('');
  }
  return lines.join('\n');
}

export function replaceSection(document, section) {
  const first = document.indexOf(start);
  const last = document.indexOf(end);
  if (first < 0 || last <= first || document.indexOf(start, first + start.length) >= 0 || document.indexOf(end, last + end.length) >= 0) {
    throw new Error('BACKLOG.md must contain exactly one ordered pair of backlog markers');
  }
  return document.slice(0, first + start.length) + '\n' + section + document.slice(last);
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length > 1 || (args.length && !['--write', '--check'].includes(args[0]))) {
    throw new Error('Usage: node scripts/backlog.mjs [--write|--check]');
  }
  const issueDirectory = resolve(root, directory);
  const names = (await readdir(issueDirectory)).filter((name) => /^\d+-.*\.md$/.test(name) && Number(name.split('-')[0]) >= 23);
  const tickets = await Promise.all(names.map(async (name) => parseTicket(name, await readFile(resolve(issueDirectory, name), 'utf8'))));
  if (!tickets.length) throw new Error('No implementation tickets found');
  const path = resolve(root, 'BACKLOG.md');
  const current = await readFile(path, 'utf8');
  const updated = replaceSection(current, renderSection(tickets));
  if (args[0] === '--check') {
    if (current !== updated) throw new Error('BACKLOG.md is stale; run pnpm backlog:update');
    console.log('Backlog matches all implementation tickets.');
  } else if (args[0] === '--write') {
    await writeFile(path, updated);
    console.log('Updated BACKLOG.md.');
  } else {
    process.stdout.write(updated);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
