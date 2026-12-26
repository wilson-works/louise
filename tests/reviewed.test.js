'use strict';

/**
 * reviewed.test.js — engine/reviewed.js and POST /api/reviewed: a finished book is not reviewed until a person says so on
 * her dashboard. What the book's own files claim does not count; an example or an unfinished book has no mark; another
 * site cannot set one. Also here: her page's refusals (December 24 audit, finding 21): the server's reason reaches the
 * page, and the page takes no more letters than the server. Hermetic: temporary folders, a port from the system.
 */

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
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

test('a question that is too long is refused with the real reason, and the page stops at the same length', async () => {
  const r = await post('/api/request', { topic: 'x'.repeat(201) });
  assert.equal(r.status, 400);
  assert.match(r.body.error, /^Keep the question to 200 characters\./);
  const page = fs.readFileSync(path.join(__dirname, '..', 'dashboard', 'public', 'index.html'), 'utf8');
  for (const id of ['req-topic', 'desk-q', 'q']) assert.match(page, new RegExp(`<input id="${id}"[^>]* maxlength="200"`), id);
});
