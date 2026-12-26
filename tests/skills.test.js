'use strict';

/**
 * skills.test.js — engine/skills.js (December 25 report, finding 10): her research skills come with her, each held at the
 * version skills/versions.json names. The copies that ship are those versions; before a run they are copied into her
 * folder's .claude/skills, a changed copy is put back, and a skill that is missing or changed is named with the version
 * it should be (the research route then refuses with 409 no-skill and starts nothing). A link is never followed. A run's
 * job names the versions it uses. Hermetic: temporary folders.
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const http = require('http');
const path = require('path');
const skills = require('../engine/skills');
const { createServer } = require('../dashboard/server');
const requests = require('../engine/requests');
const { makeLibrary, tmpdir, write } = require('./fixtures');

const HOME = path.join(__dirname, '..');

/** Her folder with two small skills, named at the versions they are. */
function setup(home) {
  const h = home || tmpdir('sk-home');
  write(path.join(h, 'agent.json'), JSON.stringify({ requires: { skills: ['alpha', 'beta', '../evil', 'Bad Name'] } }));
  write(path.join(h, 'skills', 'alpha', 'SKILL.md'), '# alpha\n');
  write(path.join(h, 'skills', 'beta', 'SKILL.md'), '# beta\n');
  write(path.join(h, 'skills', 'beta', 'refs', 'notes.md'), 'notes\n');
  const name = (n, version) => ({ version, sha256: skills.fingerprint(path.join(h, 'skills', n)) });
  write(path.join(h, 'skills', 'versions.json'), JSON.stringify({ skills: { alpha: name('alpha', 'a1'), beta: name('beta', 'b2') } }));
  return { home: h, src: (...p) => path.join(h, 'skills', ...p), dest: (...p) => path.join(h, '.claude', 'skills', ...p) };
}

test('a fresh copy of her folder has every skill she requires, at the version it names', () => {
  const all = skills.check(HOME);
  assert.deepEqual(all.map((s) => s.name), ['marathon-research', 'marathon-research-council', 'distill', 'quick-research']);
  for (const s of all) assert.ok(s.ok && s.version, `${s.name}: ${s.why}`);
});

test('copied in for a run, then fresh; a changed copy is put back; line endings do not matter', () => {
  const s = setup();
  assert.deepEqual(skills.required(s.home), ['alpha', 'beta']);
  assert.deepEqual(skills.ensure({ home: s.home }), { copied: ['alpha', 'beta'], fresh: [], missing: [], used: ['alpha@a1', 'beta@b2'] });
  assert.equal(fs.readFileSync(s.dest('beta', 'refs', 'notes.md'), 'utf8'), 'notes\n');
  assert.deepEqual(skills.ensure({ home: s.home }).fresh, ['alpha', 'beta']);
  fs.writeFileSync(s.dest('alpha', 'SKILL.md'), '# alpha, steered\n');
  assert.deepEqual(skills.ensure({ home: s.home }).copied, ['alpha']);
  assert.equal(fs.readFileSync(s.dest('alpha', 'SKILL.md'), 'utf8'), '# alpha\n');
  fs.writeFileSync(s.src('alpha', 'SKILL.md'), '# alpha\r\n');
  assert.equal(skills.check(s.home)[0].ok, true);
});

test('missing, changed and unnamed skills are each said plainly, with the version', () => {
  const s = setup();
  fs.writeFileSync(s.src('alpha', 'SKILL.md'), '# another alpha\n');
  fs.rmSync(s.src('beta'), { recursive: true });
  const r = skills.ensure({ home: s.home });
  assert.deepEqual(r.missing.map(skills.problem), [
    'the alpha skill, version a1, but the files in skills/alpha are not that version',
    'the beta skill, version b2, but it is not in skills/beta',
  ]);
  assert.deepEqual([r.copied, r.used], [[], []]);
  assert.equal(skills.check(s.home, ['gamma'])[0].why, 'unnamed');
});

test('a link is never followed, and a skill over the size limit is not used', () => {
  const s = setup();
  const secret = tmpdir('sk-secret');
  write(path.join(secret, 'private.txt'), 'not to be copied\n');
  fs.symlinkSync(secret, s.src('beta', 'linked'), 'junction');
  skills.ensure({ home: s.home });
  assert.equal(fs.existsSync(s.dest('beta', 'SKILL.md')), true);
  assert.equal(fs.existsSync(s.dest('beta', 'linked')), false);
  fs.writeFileSync(s.src('alpha', 'huge.bin'), Buffer.alloc(skills.MAX_BYTES + 1));
  assert.equal(skills.check(s.home, ['alpha'])[0].why, 'missing');
});

test('POST /api/research: 409 no-skill names the version it needs and starts nothing; a run\'s job names what it uses', async () => {
  const lib = makeLibrary();
  const s = setup(lib.home);
  requests.add(requests.queueFile(lib.home), { topic: 'Frost dates for raised beds' });
  const fake = path.join(tmpdir('sk-fake'), 'fake-claude.js');
  write(fake, 'process.exit(0)\n');
  const jobs = [];
  const launch = (job) => { jobs.push(job); fs.writeFileSync(job.runFile, JSON.stringify({ token: job.token, pid: process.pid, ended: new Date().toISOString(), code: 0 })); };
  const server = createServer({ home: lib.home, roots: lib.roots, writeRoot: lib.root, claude: fake, launch });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  const start = () => new Promise((resolve, reject) => {
    const rq = http.request({ host: '127.0.0.1', port, method: 'POST', path: '/api/research', headers: { Host: `127.0.0.1:${port}`, 'Content-Type': 'application/json' } }, (r) => {
      let body = '';
      r.on('data', (c) => { body += c; });
      r.on('end', () => resolve({ status: r.statusCode, body: JSON.parse(body) }));
    });
    rq.on('error', reject);
    rq.end('{}');
  });
  try {
    fs.renameSync(s.src('beta'), s.src('beta-away'));
    const no = await start();
    assert.equal(no.status, 409);
    assert.equal(no.body.reason, 'no-skill');
    assert.match(no.body.error, /^To research I need the beta skill, version b2, but it is not in skills\/beta\./);
    assert.equal(jobs.length, 0);
    fs.renameSync(s.src('beta-away'), s.src('beta'));
    assert.equal((await start()).status, 202);
    assert.deepEqual(jobs[0].skills, ['alpha@a1', 'beta@b2']);
  } finally { await new Promise((r) => server.close(r)); }
});
