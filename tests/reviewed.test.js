'use strict';

/**
 * reviewed.test.js — engine/reviewed.js and POST /api/reviewed: a finished book is not reviewed until a person says so on
 * her dashboard. What the book's own files claim does not count; an example or an unfinished book has no mark; another
 * site cannot set one. The mark is for what the person saw: a card or council notes that join the book later, or a changed
 * page, take it away until a person looks again. Also here: her page's refusals (December 24 audit, finding 21): the server's reason reaches the
 * page, and the page takes no more letters than the server. Hermetic: temporary folders, a port from the system.
 */

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const library = require('../engine/library');
const reviewed = require('../engine/reviewed');
const { createServer } = require('../dashboard/server');
const { makeLibrary, write } = require('./fixtures');

const FROST = '0-t-2026-09-01-frost-dates';
let lib;
let server;
let base;
const post = async (p, body, headers) => {
  const r = await fetch(base + p, { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, headers), body: JSON.stringify(body) });
  return { status: r.status, body: await r.json() };
};
const markOf = async (id) => (await (await fetch(`${base}/api/book/${id}`)).json()).reviewed;

before(async () => {
  lib = makeLibrary();
  write(path.join(lib.root, '2026-09-01-frost-dates', 'meta.json'), JSON.stringify({ title: 'Frost dates for raised beds', status: 'complete', reviewed: true }));
  library.invalidate();
  server = createServer({ home: lib.home, roots: lib.roots });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => new Promise((r) => server.close(r)));

test('a new book is not reviewed, whatever it says of itself, until a person marks it; the mark can come off', async () => {
  assert.equal(await markOf(FROST), false);
  assert.deepEqual(await post('/api/reviewed', { book: FROST, reviewed: true }), { status: 200, body: { reviewed: true } });
  assert.equal(await markOf(FROST), true);
  const { books } = await (await fetch(`${base}/api/library`)).json();
  assert.equal(books.find((b) => b.id === FROST).reviewed, true);
  assert.ok(books.some((b) => b.reviewed === false));
  assert.equal((await post('/api/reviewed', { book: FROST, reviewed: false })).status, 200);
  assert.equal(await markOf(FROST), false);
});

test('refused: another site, an unknown book, no answer, an unfinished book; an example has no mark', async () => {
  assert.equal((await post('/api/reviewed', { book: FROST, reviewed: true }, { Origin: 'http://evil.example.org' })).status, 403);
  assert.equal((await post('/api/reviewed', { book: '0-t-nope', reviewed: true })).status, 404);
  assert.equal((await post('/api/reviewed', { book: FROST })).status, 400);
  assert.equal((await post('/api/reviewed', { book: '0-t-2026-10-03-bread-ovens', reviewed: true })).status, 409);
  assert.equal(await markOf('0-t-2026-10-03-bread-ovens'), null);
  const ix = library.buildIndex([Object.assign({}, lib.roots[0], { example: true })]);
  assert.equal(reviewed.of({}, ix, ix.byId.get(FROST)), null);
});

test('a reviewed book is not reviewed once what it shows has changed, on the shelf and open, until it is marked again', async () => {
  const at = (...p) => path.join(lib.root, ...p);
  const onShelf = async () => (await (await fetch(`${base}/api/library`)).json()).books.find((b) => b.id === FROST).reviewed;
  const says = async (want, why) => {
    library.invalidate();
    assert.equal(await markOf(FROST), want, `open: ${why}`);
    assert.equal(await onShelf(), want, `shelf: ${why}`);
  };
  const press = async (why) => {
    library.invalidate();
    assert.equal((await post('/api/reviewed', { book: FROST, reviewed: true })).status, 200);
    await says(true, why);
  };
  await press('marked');

  write(at('2026-12-25-new', '01-overview.md'), '# Overview\n\nAbout something else.\n');
  write(at('2026-12-25-new', 'meta.json'), JSON.stringify({ title: 'Something else', status: 'complete' }));
  await says(true, 'an unrelated new book');

  const changes = {
    'a new card that names it': () => write(at('summaries', 'planting.md'), '# Planting\n\nSee 2026-09-01-frost-dates for the dates.\n'),
    'new council notes that name it': () => write(at('council', 'council-summary-2026-12-25T10-00.md'), '# Notes\n\n### 2026-09-01-frost-dates\n'),
    'a changed page': () => write(at('2026-09-01-frost-dates', '01-overview.md'), '# Overview\n\nPlant in March [^1].\n'),
  };
  for (const [why, change] of Object.entries(changes)) {
    change();
    await says(false, why);
    await press(`marked again after ${why}`);
  }
});

test('her look-up says "Not reviewed" when a new card has joined a reviewed book', () => {
  const own = makeLibrary();
  fs.cpSync(path.join(__dirname, '..', 'engine'), path.join(own.home, 'engine'), { recursive: true });
  fs.copyFileSync(path.join(__dirname, '..', 'package.json'), path.join(own.home, 'package.json'));
  write(path.join(own.home, 'louise.config.json'), JSON.stringify({ library: { roots: [{ label: 'T', path: own.root }] } }));
  const lookUp = () => {
    const r = spawnSync(process.execPath, [path.join('engine', 'library.js'), 'find', 'frost dates raised beds'], { cwd: own.home, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    const first = r.stdout.split(/^2\. /m)[0];
    assert.match(first, /^1\. Frost dates for raised beds /);
    return first;
  };
  reviewed.mark(reviewed.reviewedFile(own.home), library.buildIndex(own.roots), FROST, true);
  assert.doesNotMatch(lookUp(), /Not reviewed/);
  write(path.join(own.root, 'summaries', 'planting.md'), '# Planting\n\nSee 2026-09-01-frost-dates for the dates.\n');
  const now = lookUp();
  assert.match(now, /Summary card: .*planting\.md/);
  assert.match(now, /Not reviewed/);
});

test('a mark with no fingerprint does not count, and a book with a page that cannot be read is not reviewed', () => {
  const own = makeLibrary();
  const file = reviewed.reviewedFile(own.home);
  const ix = library.buildIndex(own.roots);
  const frost = ix.byId.get(FROST);
  reviewed.mark(file, ix, FROST, true);
  const have = reviewed.marks(file);
  assert.equal(reviewed.of(have, ix, frost), true);
  const [key] = Object.keys(have);
  for (const old of ['2026-12-25T10:00:00.000Z', { at: '2026-12-25T10:00:00.000Z' }, null]) assert.equal(reviewed.of({ [key]: old }, ix, frost), false);
  fs.renameSync(frost.pages[1].file, `${frost.pages[1].file}.away`);
  assert.equal(reviewed.of(have, ix, frost), false);
  assert.throws(() => reviewed.mark(file, ix, FROST, true), { status: 409 });
});

test('a question that is too long is refused with the real reason, and the page stops at the same length', async () => {
  const r = await post('/api/request', { topic: 'x'.repeat(201) });
  assert.equal(r.status, 400);
  assert.match(r.body.error, /^Keep the question to 200 characters\./);
  const page = fs.readFileSync(path.join(__dirname, '..', 'dashboard', 'public', 'index.html'), 'utf8');
  for (const id of ['req-topic', 'desk-q', 'q']) assert.match(page, new RegExp(`<input id="${id}"[^>]* maxlength="200"`), id);
});
