'use strict';

/**
 * engine/reviewed.js — which finished books a person has reviewed. Node built-ins only. A new book is not reviewed until
 * someone presses "Mark as reviewed" in it on her dashboard. The mark is kept in state/reviewed.json, on this computer
 * only, and not in the book: a research run writes the book, so a page it read could have it claim a review.
 *
 * The mark is for the book as it was that day: it keeps a fingerprint of the title and of every page. A run cannot change
 * an old book's own files (engine/guard.js), but a new card or new council notes can still join an old book. Then, or when
 * a page changes, the book is not reviewed until a person looks again. A mark with no fingerprint does not count.
 *
 * The file: { "reviewed": { "<the book's lasting key, engine/seen.js>": { "at": "<ISO time>", "print": "<sha256>" } } }
 *
 *   reviewedFile(home)                    state/reviewed.json
 *   marks(file)                           the marks
 *   of(marks, index, book)                true (marked, and still what the person saw), false, or null for a book
 *                                         nobody needs to review (one of the invented examples, or one not finished)
 *   mark(file, index, id, reviewed, now)  sets or takes off the mark: { reviewed }. Throws with .status 400, 404 or 409
 */

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { keyOf } = require('./seen');

const reviewedFile = (home) => path.join(home, 'state', 'reviewed.json');

function marks(file) {
  let s;
  try { s = fs.readFileSync(file, 'utf8'); } catch (e) { if (e.code === 'ENOENT') return {}; throw e; }
  const v = JSON.parse(s);
  return v && v.reviewed && typeof v.reviewed === 'object' ? v.reviewed : {};
}

/** What the book shows, as one sha256: its title, then each page's kind, path in the library and contents, in order. Each
 *  part goes in with its length, so words cannot move from one part to the next unseen. Null when a page cannot be read. */
function fingerprint(book) {
  const hash = crypto.createHash('sha256');
  const add = (part) => { const b = Buffer.from(part); hash.update(`${b.length}:`).update(b); };
  try {
    add(book.title);
    for (const p of book.pages) {
      add(p.kind);
      add(path.relative(book.rootPath, p.file).split(path.sep).join('/'));
      add(fs.readFileSync(p.file));
    }
  } catch (_) { return null; }
  return hash.digest('hex');
}

function of(have, index, book) {
  if (book.example || book.status !== 'finished') return null;
  const key = keyOf(index, book);
  const was = Object.prototype.hasOwnProperty.call(have, key) && have[key] ? have[key].print : null;
  return Boolean(was) && was === fingerprint(book);
}

function mark(file, index, id, reviewed, now) {
  const no = (status, message) => Object.assign(new Error(message), { status });
  const book = typeof id === 'string' ? index.byId.get(id) : null;
  if (!book) throw no(404, 'There is no such book on the shelves.');
  if (typeof reviewed !== 'boolean') throw no(400, 'Say whether you have reviewed this book: true or false.');
  const have = marks(file);
  if (of(have, index, book) === null) throw no(409, 'Only a finished book of your own can be marked as reviewed.');
  if (reviewed) {
    const print = fingerprint(book);
    if (!print) throw no(409, 'A page of this book cannot be read right now, so it cannot be marked as reviewed.');
    have[keyOf(index, book)] = { at: new Date(now || Date.now()).toISOString(), print };
  } else delete have[keyOf(index, book)];
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify({ reviewed: have }, null, 1)}\n`, 'utf8');
  fs.renameSync(tmp, file);
  return { reviewed };
}

module.exports = { reviewedFile, marks, of, mark };
