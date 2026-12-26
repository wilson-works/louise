'use strict';

/**
 * engine/skills.js — the research skills Louise works by. They come with her, in skills/<name>/, each held at one
 * version, and a run notes which it used. Node built-ins only.
 *
 * skills/versions.json names, for every skill, the version (the commit of the public pack it was taken from) and the
 * fingerprint (sha256) of its files. Nothing is looked for anywhere else on the computer, so a newer or changed copy
 * in the person's own Claude Code never reaches her unread. To take a newer version: copy it into skills/<name>/, read
 * it, and put its version and the fingerprint `node engine/skills.js` prints into skills/versions.json.
 *
 * Before a run started from her dashboard, each skill named in agent.json requires.skills is copied (never linked) to
 * <her folder>/.claude/skills/<name>/, where that run loads it as a project skill. That folder is git-ignored, and a
 * run may not write there. A copy whose files are no longer the named version is put back. A skill that is not there,
 * or whose files are not the named version, is missing: the run does not start, and says which version it needs.
 *
 * Limits: a skill name is lower-case letters, digits and dashes; a link (file or folder) is never followed; at most 8
 * levels, 500 files and 8 MB a skill. A fingerprint does not depend on the line endings git gave the files.
 *
 *   required(home)              the skill names in her agent.json
 *   check(home, names)          [{ name, version, sha256, ok, why }]   why: 'unnamed' | 'missing' | 'changed' | null
 *   problem(skill)              what is wrong with one of those, in words
 *   ensure({ home, names })     { copied: [names], fresh: [names], missing: [those that are not ok, as check gives
 *                                 them], used: ["<name>@<version>", ...] }
 *   fingerprint(dir)            the sha256 of a skill folder's files, or null
 *
 * CLI (from her folder):
 *   node engine/skills.js         each skill, its version, and whether its files are that version
 *   node engine/skills.js used    one line for a run's summary book: [marathon-research@0b293a8, ...]
 * Exit code 1 when a skill is missing or changed.
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const NAME_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;
const MAX_DEPTH = 8;
const MAX_FILES = 500;
const MAX_BYTES = 8 * 1024 * 1024;

const realDir = (p) => { try { return fs.lstatSync(p).isDirectory(); } catch (_) { return false; } };
const readJson = (file) => { try { return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')); } catch (_) { return null; } };

function required(home) {
  const m = readJson(path.join(home, 'agent.json'));
  const list = m && m.requires && Array.isArray(m.requires.skills) ? m.requires.skills : [];
  return list.filter((n) => typeof n === 'string' && NAME_RE.test(n));
}

/** Every plain file under dir (links skipped), as relative paths in a fixed order, or null when over the limits. */
function listing(dir) {
  const out = [];
  let bytes = 0;
  const walk = (d, rel, depth) => {
    if (depth > MAX_DEPTH) return false;
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (e.isSymbolicLink()) continue;
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) { if (!walk(path.join(d, e.name), r, depth + 1)) return false; continue; }
      if (!e.isFile()) continue;
      bytes += fs.lstatSync(path.join(d, e.name)).size;
      out.push(r);
      if (out.length > MAX_FILES || bytes > MAX_BYTES) return false;
    }
    return true;
  };
  return walk(dir, '', 0) ? out.sort() : null;
}

function fingerprint(dir) {
  const files = realDir(dir) ? listing(dir) : null;
  if (!files || !files.includes('SKILL.md')) return null;
  const h = crypto.createHash('sha256');
  for (const f of files) {
    const text = fs.readFileSync(path.join(dir, ...f.split('/')), 'latin1').replace(/\r\n/g, '\n');
    h.update(`${f}\0${text.length}\0`).update(text, 'latin1');
  }
  return h.digest('hex');
}

function check(home, names) {
  const named = (readJson(path.join(home, 'skills', 'versions.json')) || {}).skills || {};
  return (names || required(home)).map((name) => {
    const v = NAME_RE.test(name) && Object.prototype.hasOwnProperty.call(named, name) ? named[name] : null;
    if (!v || typeof v.version !== 'string' || typeof v.sha256 !== 'string') return { name, version: null, sha256: null, ok: false, why: 'unnamed' };
    const sha256 = fingerprint(path.join(home, 'skills', name));
    const why = !sha256 ? 'missing' : sha256 !== v.sha256 ? 'changed' : null;
    return { name, version: v.version, sha256, ok: !why, why };
  });
}

function problem(s) {
  if (s.why === 'unnamed') return `the ${s.name} skill, but skills/versions.json does not say which version`;
  const what = `the ${s.name} skill, version ${s.version}`;
  return s.why === 'changed' ? `${what}, but the files in skills/${s.name} are not that version` : `${what}, but it is not in skills/${s.name}`;
}

function ensure(opts) {
  const o = opts || {};
  const home = path.resolve(o.home);
  const base = path.join(home, '.claude', 'skills');
  const result = { copied: [], fresh: [], missing: [], used: [] };
  for (const s of check(home, o.names)) {
    if (!s.ok) { result.missing.push(s); continue; }
    result.used.push(`${s.name}@${s.version}`);
    const src = path.join(home, 'skills', s.name);
    const dest = path.join(base, s.name);
    if (fingerprint(dest) === s.sha256) { result.fresh.push(s.name); continue; }
    fs.mkdirSync(base, { recursive: true });
    const tmp = path.join(base, `.${s.name}.${process.pid}.tmp`);
    fs.rmSync(tmp, { recursive: true, force: true });
    for (const f of listing(src)) {
      const to = path.join(tmp, ...f.split('/'));
      fs.mkdirSync(path.dirname(to), { recursive: true });
      fs.copyFileSync(path.join(src, ...f.split('/')), to);
    }
    // The old copy goes: a link there is removed as a link, never followed.
    let old = null;
    try { old = fs.lstatSync(dest); } catch (_) { old = null; }
    if (old && old.isSymbolicLink()) { try { fs.unlinkSync(dest); } catch (_) { fs.rmdirSync(dest); } }
    else if (old) fs.rmSync(dest, { recursive: true, force: true });
    fs.renameSync(tmp, dest);
    result.copied.push(s.name);
  }
  return result;
}

module.exports = { ensure, check, problem, required, fingerprint, MAX_BYTES };

if (require.main === module) {
  const all = check(path.join(__dirname, '..'));
  if (process.argv[2] === 'used') process.stdout.write(`[${all.map((s) => `${s.name}@${s.ok ? s.version : 'not-the-named-version'}`).join(', ')}]\n`);
  else for (const s of all) process.stdout.write(`${s.ok ? `${s.name}: version ${s.version}, as named` : `I need ${problem(s)}`}${s.sha256 ? ` (fingerprint ${s.sha256})` : ''}\n`);
  process.exit(all.every((s) => s.ok) ? 0 : 1);
}
