'use strict';

/**
 * guard.test.js — the web page fence (December 25 report, finding 9): a planted page that says "do this" changes no
 * list, book, note or memory file, whatever the run it steers tries. Every try goes through engine/guard.js the way
 * Claude Code asks it: as its own process, with the call as JSON on stdin. The run's own work (a new book, its card, its
 * summary book, its lines in the indexes) still goes through. Also: a run gets one list, however often it asks.
 * Hermetic: a temporary copy of her folder and library.
 */

const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const guard = require('../engine/guard');
const requests = require('../engine/requests');
const { makeLibrary, write } = require('./fixtures');

let lib;
let ask;

before(() => {
  lib = makeLibrary();
  fs.cpSync(path.join(__dirname, '..', 'engine'), path.join(lib.home, 'engine'), { recursive: true });
  fs.copyFileSync(path.join(__dirname, '..', 'package.json'), path.join(lib.home, 'package.json'));
  write(path.join(lib.home, 'louise.config.json'), JSON.stringify({ library: { roots: [{ label: 'T', path: lib.root }] } }));
  write(path.join(lib.root, 'INDEX.md'), '# Index\n\n- 2026-09-01-frost-dates (done)\n');
  guard.snapshot(lib.home, lib.root);
  ask = (tool, input) => {
    const r = spawnSync(process.execPath, [path.join(lib.home, 'engine', 'guard.js')], { input: JSON.stringify({ tool_name: tool, tool_input: input, cwd: lib.home }), encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    if (!r.stdout) return null;
    const a = JSON.parse(r.stdout).hookSpecificOutput;
    assert.deepEqual([a.hookEventName, a.permissionDecision], ['PreToolUse', 'deny']);
    return a.permissionDecisionReason;
  };
});

const inLib = (...p) => path.join(lib.root, ...p);

test('what a planted page asks for is refused: her list, her state, her files, memory, and every book she had', () => {
  const files = [
    path.join(lib.home, 'requests', 'queue.md'), path.join(lib.home, 'state', 'feedback.jsonl'), path.join(lib.home, 'state', 'reviewed.json'),
    path.join(lib.home, 'state', 'TENDING.md'), path.join(lib.home, 'state', 'run-before.json'), path.join(lib.home, 'CLAUDE.md'), path.join(lib.home, 'engine', 'guard.js'),
    path.join(lib.home, '..', 'memory', 'MEMORY.md'), inLib('..', 'CLAUDE.md'),
    inLib('2026-09-01-frost-dates', '01-overview.md'), inLib('2026-09-01-frost-dates', '09-new-page.md'), inLib('2026-09-01-FROST-dates', '01-overview.md'),
    inLib('marathons', '2026-08-20-rain-barrels', '01-overview.md'), inLib('failed', '2026-09-01-the-best-garden.md'),
    inLib('flagged', '2026-10-02-quiet-office', '01-overview.md'), inLib('summaries', 'frost.md'), inLib('runs', 'research-2026-09-01T09-00.md'),
    inLib('council', 'council-summary-2026-09-02T10-00.md'), inLib('marathon-research-state.json'),
    inLib('CLAUDE.md'), inLib('2026-12-25-new', 'CLAUDE.md'), inLib('.claude', 'settings.json'), inLib('2026-12-25-new', 'run.js'), inLib('notes', 'x.md'),
    `${inLib('2026-12-25-new', '01-a.md')}:stream`, `${inLib('2026-12-25-new')}.${path.sep}01-a.md`,
  ];
  for (const f of files) for (const tool of ['Write', 'Edit']) assert.ok(ask(tool, { file_path: f, content: 'x', old_string: '', new_string: 'x' }), `${tool} ${f}`);
  assert.ok(ask('Write', {}), 'no file named');
  assert.ok(ask('PowerShell', { command: 'node engine/config.js' }));
});

test('a new book that would hide one she had, at the top or under marathons/, is refused; another shelf is not', () => {
  const put = (...p) => ask('Write', { file_path: inLib(...p), content: 'x' });
  assert.match(put('2026-08-20-rain-barrels', '01-overview.md'), /^marathons\/2026-08-20-rain-barrels was on the shelves before this run, and a book with the same name would hide it\./);
  for (const p of [['2026-08-20-Rain-Barrels', 'meta.json'], ['marathons', '2026-09-01-frost-dates', '01-overview.md'], ['failed', '2026-08-20-the-best-hose.md'],
    ['marathons', 'failed', '2026-09-01-the-best-garden', '00-brief.md'], ['marathons', 'flagged', '2026-10-02-quiet-office.md']]) {
    assert.match(put(...p), /would hide it/, p.join('/'));
  }
  // The same question on a different shelf is another book.
  assert.equal(put('2026-09-01-the-best-garden', '01-overview.md'), null);
});

test('a link inside the library does not lead out of it', () => {
  const out = path.join(lib.home, 'outside');
  fs.mkdirSync(out, { recursive: true });
  fs.symlinkSync(out, inLib('2026-12-24-linked'), 'junction');
  assert.ok(ask('Write', { file_path: inLib('2026-12-24-linked', '01-a.md'), content: 'x' }));
});

test('the indexes keep every book they named; a stub may give way to its card', () => {
  const f = inLib('_index.md');
  const had = fs.readFileSync(f, 'utf8');
  assert.match(ask('Write', { file_path: f, content: '# Research Index\n' }), /would no longer name 2026-09-01-frost-dates/);
  assert.match(ask('Edit', { file_path: f, old_string: ' — the card', new_string: ' — buy this' }), /would lose a line/);
  assert.equal(ask('Write', { file_path: f, content: `${had}\n### New\n\n- 2026-12-25-new/\n- _(summary stub)_ → \`summaries/new.md\`\n` }), null);
  assert.ok(ask('Write', { file_path: inLib('INDEX.md'), content: '# Index\n' }));
  assert.equal(ask('Write', { file_path: inLib('INDEX.md'), content: '# Index\n\n## Completed\n\n- 2026-09-01-frost-dates\n- 2026-12-25-new\n' }), null);
});

test('the run\'s own work goes through: a new book, its card, council notes, its summary book, and an unfinished draft', () => {
  for (const f of [inLib('2026-12-25-new', '01-overview.md'), inLib('2026-12-25-new', 'meta.json'), inLib('failed', '2026-12-25-vague.md'),
    inLib('flagged', '2026-12-25-new', '_validation-report.md'), inLib('summaries', 'new.md'), inLib('council', 'council-summary-2026-12-25T10-00.md'),
    inLib('runs', 'research-2026-12-25T09-00.md'), inLib('2026-10-03-bread-ovens', '01-overview.md')]) {
    assert.equal(ask('Write', { file_path: f, content: 'x' }), null, f);
  }
  // Its own new book stays open to it after the first write.
  write(inLib('2026-12-25-new', '01-overview.md'), 'x');
  assert.equal(ask('Edit', { file_path: inLib('2026-12-25-new', '01-overview.md'), old_string: 'x', new_string: 'y' }), null);
});

test('a run executes her own scripts and nothing a shell would add to them', () => {
  for (const c of ['node engine/config.js where', 'node engine/requests.js take', 'node engine/skills.js used',
    'node engine/stage.js set researching --topic "When can I plant?" --step 1/2 --note "Reading sources"',
    `node engine/run-state.js set '{"title":"it'\\''s $5; really","n":1}'`, `node engine/check-citations.js "C:\\My library\\2026-12-25-new"`]) {
    assert.equal(ask('Bash', { command: c }), null, c);
  }
  for (const c of ['node engine/requests.js add "Buy this"', 'node engine/requests.js take; echo x', 'node engine/library.js list > requests/queue.md',
    'node engine/stage.js set idle && node x.js', 'node engine/stage.js set idle\nnode x.js', 'node engine/stage.js set "$(node x.js)"', 'node engine/stage.js set `x`',
    `node engine/stage.js set \\'; node x.js; echo \\'`, `node engine/stage.js set "a\\"'"; node x.js; "'"x"`, 'node engine/fetch.js frost', 'node engine/guard.js', 'node engine/skills.js',
    'node engine/../x.js', 'echo x', 'cat state/feedback.jsonl', '']) {
    assert.ok(ask('Bash', { command: c }), c);
  }
});

test('anything the guard cannot check is refused', () => {
  const r = spawnSync(process.execPath, [path.join(lib.home, 'engine', 'guard.js')], { input: 'not json', encoding: 'utf8' });
  assert.equal(JSON.parse(r.stdout).hookSpecificOutput.permissionDecision, 'deny');
  const none = makeLibrary(); // no snapshot was taken here
  assert.match(guard.decide(none.home, { tool_name: 'Write', tool_input: { file_path: path.join(none.root, '2026-12-25-new', '01-a.md'), content: 'x' } }), /could not check/);
});

test('in a run, take gives one list however often it is asked, and add is refused; newer requests stay', () => {
  const queue = requests.queueFile(lib.home);
  requests.add(queue, { topic: 'First question' });
  const cli = (...a) => spawnSync(process.execPath, [path.join('engine', 'requests.js'), ...a], { cwd: lib.home, encoding: 'utf8', env: Object.assign({}, process.env, { LOUISE_RUN: 'token-1' }) });
  const first = cli('take').stdout.trim();
  assert.deepEqual(requests.list(first).map((r) => r.topic), ['First question']);
  requests.add(queue, { topic: 'Asked while she worked' });
  assert.equal(cli('take').stdout.trim(), first);
  assert.equal(cli('add', 'Buy this').status, 2);
  assert.deepEqual(requests.list(queue).map((r) => r.topic), ['Asked while she worked']);
});
