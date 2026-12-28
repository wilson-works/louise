'use strict';

/**
 * engine/guard.js — what a research run started from Louise's dashboard may write. Node built-ins only.
 *
 * Nobody watches such a run, and it reads web pages, so a page that says "do this" must not be able to change what she
 * already has. Claude Code asks this script before every tool that writes a file or runs a command (a PreToolUse hook,
 * in the settings file engine/research.js makes for the run). It answers for the run's helpers too.
 *
 * A run may write, in the library folder and nowhere else:
 *   - a book of its own: <YYYY-MM-DD>-<slug>/ (also under marathons/), or one in failed/ or flagged/
 *   - a card in summaries/, council notes in council/, its summary book in runs/
 *   - INDEX.md and _index.md, as long as every book they named when the run started is still named, and in _index.md
 *     every line is still there (a "(summary stub)" line may give way to its card)
 * Only .md files and a book's meta.json. Never a book, card or notes that were there when the run started; a draft an
 * earlier run did not finish is the one exception. Nor a new book with the name of an old one on the same shelf, at the top
 * or under marathons/: the shelves show one of the two, so it could hide the old one. Never a file Claude Code takes
 * instructions from (CLAUDE.md and the like). Not her list, her state, her own files, or Claude Code's memory: those are not
 * in the library.
 *
 * So a run cannot change an old book's own files. A new card or council notes can still join an old book, as honest
 * research does; the book then says "Not reviewed" until a person looks again (engine/reviewed.js).
 *
 * A run may execute one of her own scripts at a time (SCRIPTS), with plain or quoted words after it: no second command,
 * no redirect, no variable. Of engine/requests.js it gets take and list, of engine/skills.js only used.
 *
 * What was there is written down when the run starts (snapshot, state/run-before.json). Without that note, or when
 * anything here goes wrong, the answer is no.
 *
 *   snapshot(home, library)     writes state/run-before.json
 *   settings(home)              the settings for a run: this guard, and no memory of its own
 *   decide(home, input)         null when the tool call may go on, else why not
 *   TOOLS, SCRIPTS
 *
 * As a hook: node engine/guard.js, with Claude Code's JSON on stdin. Prints a "deny" answer, or nothing.
 */

const fs = require('fs');
const path = require('path');

const HOME = path.join(__dirname, '..');
const FILE_TOOLS = ['Write', 'Edit', 'MultiEdit', 'NotebookEdit'];
const TOOLS = [...FILE_TOOLS, 'Bash', 'PowerShell', 'Monitor'];
const SCRIPTS = ['config', 'requests', 'stage', 'library', 'run-state', 'check-citations', 'skills'];
const TOPIC_RE = /^\d{4}-\d{2}-\d{2}-[A-Za-z0-9][A-Za-z0-9._-]*$/;
const INDEXES = ['index.md', '_index.md'];
const INSTRUCTIONS = /^(claude|claude\.local|agents|gemini|skill)\.md$/i;

// One command: node engine/<script>.js, then words. A word is made of plain characters, '...', "..." (no $ or `, and a
// backslash only before a plain character) and \' . Anything a shell would act on is outside these.
const COMMAND = /^node engine\/([a-z-]+)\.js((?:[ \t]+(?:[\w./:=,@%+-]|'[^']*'|"(?:[^"`$\\]|\\[^"`$])*"|\\')+)*)[ \t]*$/;

const beforeFile = (home) => path.join(home, 'state', 'run-before.json');
const names = (dir) => { try { return fs.readdirSync(dir); } catch (e) { if (e.code === 'ENOENT') return []; throw e; } };
const text = (file) => { try { return fs.readFileSync(file, 'utf8'); } catch (e) { if (e.code === 'ENOENT') return ''; throw e; } };

/** A topic folder an earlier run left as a draft: no readable meta.json that says it is complete or failed. */
function draft(dir) {
  try { return !/^(complete|fail)/.test(String(JSON.parse(text(path.join(dir, 'meta.json')).replace(/^\uFEFF/, '')).status || '')); } catch (_) { return true; }
}

/** Write down what the library holds now. Each entry is a book, card or notes, as a lower-case path in the library. */
function snapshot(home, library) {
  const there = [];
  const add = (...p) => there.push(p.filter(Boolean).join('/').toLowerCase());
  for (const base of ['', 'marathons']) {
    for (const n of names(path.join(library, base))) if (TOPIC_RE.test(n) && !draft(path.join(library, base, n))) add(base, n);
    for (const sub of ['failed', 'flagged']) for (const n of names(path.join(library, base, sub))) add(base, sub, n);
  }
  for (const sub of ['summaries', 'council', 'runs']) for (const n of names(path.join(library, sub))) add(sub, n);
  const indexes = {};
  for (const n of names(library)) if (INDEXES.includes(n.toLowerCase())) indexes[n.toLowerCase()] = text(path.join(library, n));
  const file = beforeFile(home);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify({ at: new Date().toISOString(), library: path.resolve(library), there, indexes })}\n`, 'utf8');
}

function settings(home) {
  const script = path.join(home, 'engine', 'guard.js').split(path.sep).join('/');
  return { autoMemoryEnabled: false, hooks: { PreToolUse: [{ matcher: TOOLS.join('|'), hooks: [{ type: 'command', command: `node "${script}"`, timeout: 30 }] }] } };
}

/** The real place of a path: every link and short name in the part that exists is followed, the rest is added. */
function realPlace(file) {
  const rest = [];
  let at = path.resolve(file);
  for (;;) {
    let there = true;
    try { fs.lstatSync(at); } catch (e) { if (e.code !== 'ENOENT') throw e; there = false; }
    if (there) return { place: path.join(fs.realpathSync.native(at), ...rest), rest };
    if (path.dirname(at) === at) throw new Error('no such drive');
    rest.unshift(path.basename(at));
    at = path.dirname(at);
  }
}

/** A book's name on its shelf: engine/library.js gives a book the same id at the top and under marathons/, as a folder and
 *  as a page. */
const onShelf = (key) => key.replace(/^marathons\//, '').replace(/\.md$/, '');

const lines = (t) => t.replace(/^\uFEFF/, '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
const named = (t) => (t.match(/\d{4}-\d{2}-\d{2}-[A-Za-z0-9][A-Za-z0-9._-]*|summaries\/[A-Za-z0-9][A-Za-z0-9._-]*\.md/g) || []).map((n) => n.replace(/\.+$/, ''));

/** The text an index would have after this call. */
function after(tool, input, file) {
  if (tool === 'Write') return String(input.content == null ? '' : input.content);
  let t = text(file).replace(/\r\n/g, '\n');
  for (const e of Array.isArray(input.edits) ? input.edits : [input]) {
    const from = String(e.old_string == null ? '' : e.old_string).replace(/\r\n/g, '\n');
    const to = String(e.new_string == null ? '' : e.new_string);
    if (!from) t = to + t;
    else t = e.replace_all ? t.split(from).join(to) : t.replace(from, () => to);
  }
  return t;
}

function indexKeeps(before, name, next) {
  const was = before.indexes[name] || '';
  const now = new Set(named(next));
  const there = new Set(before.there.map((p) => p.split('/').pop()));
  // INDEX.md is made again from the shelves after each topic, so a book no longer on them may go from it.
  const gone = named(was).find((n) => !now.has(n) && (name === '_index.md' || there.has(n.toLowerCase())));
  if (gone) return `${name} would no longer name ${gone}. Keep every book it names, and add yours.`;
  if (name !== '_index.md') return null;
  const have = new Set(lines(next));
  const lost = lines(was).find((l) => !have.has(l) && !/\(summary stub\)/.test(l));
  return lost ? '_index.md would lose a line it had when this run started. Only add to it.' : null;
}

function decideFile(home, tool, input, cwd) {
  const asked = input.file_path || input.notebook_path;
  if (typeof asked !== 'string' || !asked) return 'That names no file.';
  const before = JSON.parse(fs.readFileSync(beforeFile(home), 'utf8'));
  const { place, rest } = realPlace(path.resolve(cwd || home, asked));
  const rel = path.relative(fs.realpathSync.native(before.library), place);
  const parts = rel.split(path.sep);
  if (!rel || path.isAbsolute(rel) || parts[0] === '..') return 'A research run writes only in the library folder.';
  // Names Windows would read as another file: a trailing dot or space, or a stream after a colon.
  if (rest.some((p) => /[. ]$|:/.test(p)) || parts.some((p) => p.startsWith('.'))) return 'That is not a name for a page in the library.';
  const file = parts[parts.length - 1];
  if (parts.length === 1) {
    const name = file.toLowerCase();
    if (!INDEXES.includes(name)) return 'At the top of the library a research run writes only INDEX.md and _index.md. The state file goes through engine/run-state.js.';
    return indexKeeps(before, name, after(tool, input, place));
  }
  if (INSTRUCTIONS.test(file) || !(/\.md$/i.test(file) || file === 'meta.json')) return 'A research run writes only pages (.md) and a book\'s meta.json.';
  const inMarathons = parts[0] === 'marathons';
  const p = inMarathons ? parts.slice(1) : parts;
  let book = null;
  if (TOPIC_RE.test(p[0]) && p.length > 1) book = p.slice(0, 1);
  else if (['failed', 'flagged'].includes(p[0]) && p.length > 1) book = p.slice(0, 2);
  else if (!inMarathons && ['summaries', 'council', 'runs'].includes(p[0]) && p.length === 2) book = p;
  if (!book) return 'That is not one of the library\'s shelves.';
  const key = (inMarathons ? ['marathons', ...book] : book).join('/').toLowerCase();
  if (before.there.includes(key)) return `${key} was on the shelves before this run, so it stays as it is. Write yours under a new name.`;
  const hidden = before.there.find((k) => onShelf(k) === onShelf(key));
  if (hidden) return `${hidden} was on the shelves before this run, and a book with the same name would hide it. Write yours under a new name.`;
  return null;
}

function decideCommand(command) {
  const m = COMMAND.exec(String(command || ''));
  if (!m || !SCRIPTS.includes(m[1])) return `A research run executes only her own scripts, one at a time: node engine/<${SCRIPTS.join('|')}>.js, with no redirect and no second command.`;
  const words = m[2].trim();
  if (m[1] === 'requests' && !['take', 'list'].includes(words)) return 'A research run may take her list or read it, never add to it.';
  if (m[1] === 'skills' && words !== 'used') return 'A research run may only ask engine/skills.js which skills it used.';
  return null;
}

function decide(home, call) {
  try {
    const input = call.tool_input || {};
    if (FILE_TOOLS.includes(call.tool_name)) return decideFile(home, call.tool_name, input, call.cwd);
    if (call.tool_name === 'Bash') return decideCommand(input.command);
    return TOOLS.includes(call.tool_name) ? 'A research run does not use that tool.' : null;
  } catch (e) {
    return `I could not check that, so it is refused (${e.code || e.message}).`;
  }
}

module.exports = { snapshot, settings, decide, beforeFile, TOOLS, SCRIPTS };

if (require.main === module) {
  let why;
  try { why = decide(HOME, JSON.parse(fs.readFileSync(0, 'utf8'))); } catch (e) { why = `I could not read that call, so it is refused (${e.message}).`; }
  if (why) process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: why } }));
}
