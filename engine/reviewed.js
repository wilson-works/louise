'use strict';

/**
 * engine/reviewed.js — which finished books a person has reviewed. Node built-ins only. A new book is not reviewed until
 * someone presses "Mark as reviewed" in it on her dashboard. The mark is kept in state/reviewed.json, on this computer
 * only, and not in the book: a research run writes the book, so a page it read could have it claim a review.
 *
 * The file: { "reviewed": { "<the book's lasting key, engine/seen.js>": "<ISO time>" } }
 *
 *   reviewedFile(home)                    state/reviewed.json
 *   marks(file)                           the marks
 *   of(marks, index, book)                true, false, or null for a book nobody needs to review (one of the invented
 *                                         examples, or one that is not finished)
 *   mark(file, index, id, reviewed, now)  sets or takes off the mark: { reviewed }. Throws with .status 400, 404 or 409
 */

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

const of = (have, index, book) => (book.example || book.status !== 'finished' ? null : Object.prototype.hasOwnProperty.call(have, keyOf(index, book)));

function mark(file, index, id, reviewed, now) {
  const no = (status, message) => Object.assign(new Error(message), { status });
  const book = typeof id === 'string' ? index.byId.get(id) : null;
  if (!book) throw no(404, 'There is no such book on the shelves.');
  if (typeof reviewed !== 'boolean') throw no(400, 'Say whether you have reviewed this book: true or false.');
  const have = marks(file);
  if (of(have, index, book) === null) throw no(409, 'Only a finished book of your own can be marked as reviewed.');
  if (reviewed) have[keyOf(index, book)] = new Date(now || Date.now()).toISOString();
  else delete have[keyOf(index, book)];
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify({ reviewed: have }, null, 1)}\n`, 'utf8');
  fs.renameSync(tmp, file);
  return { reviewed };
}

module.exports = { reviewedFile, marks, of, mark };
