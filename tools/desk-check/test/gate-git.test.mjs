// End-to-end gate runs against real git repositories built in a temp folder,
// the way CI uses it: a merge commit whose first parent is base, a name-status
// listing written to a file, and the gate CLI reading the repository as data.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, mkdirSync, symlinkSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const GATE = join(dirname(fileURLToPath(import.meta.url)), '..', 'gate.mjs');
const BIN = join(dirname(fileURLToPath(import.meta.url)), '..', 'bin.mjs');
const seed = JSON.parse(readFileSync(new URL('../../../bins/b001.json', import.meta.url), 'utf8'));
const FINAL = join(dirname(fileURLToPath(import.meta.url)), '..', 'final.mjs');

const skipGit = process.env.DESK_TEST_NO_GIT === '1';
const hasGit = !skipGit && spawnSync('git', ['--version']).status === 0;

const project = {
  slug: 'test-project',
  check_name: 'desk-check',
  slots: [{ pattern: '^bins/(?<item>b[0-9]{3})\\.json$', item_id: '{item}', max_bytes: 1024 }],
  protected: ['tools/**', '.github/**', 'desk/**', 'package.json'],
};

function makeRepo(prChange, proj = project) {
  const root = mkdtempSync(join(tmpdir(), 'desk-gate-'));
  const repo = join(root, 'repo');
  mkdirSync(repo);
  const env = {
    ...process.env,
    HOME: root,
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_AUTHOR_NAME: 't',
    GIT_AUTHOR_EMAIL: 't@example.invalid',
    GIT_COMMITTER_NAME: 't',
    GIT_COMMITTER_EMAIL: 't@example.invalid',
  };
  const git = (...args) => execFileSync('git', ['-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', ...args], { cwd: repo, env, stdio: ['ignore', 'pipe', 'pipe'] }).toString();
  git('init', '-q', '-b', 'main', '--template=');
  mkdirSync(join(repo, 'bins'));
  writeFileSync(join(repo, 'bins', 'b001.json'), '{"id":"b001"}');
  git('add', '-A');
  git('commit', '-q', '-m', 'base');
  git('checkout', '-q', '-b', 'pr');
  prChange(repo, git);
  git('add', '-A');
  git('commit', '-q', '-m', 'pr');
  git('checkout', '-q', '--detach', 'main');
  git('merge', '-q', '--no-ff', '-m', 'merge', 'pr');
  const scratch = join(root, 'scratch');
  mkdirSync(scratch);
  writeFileSync(join(scratch, 'name-status.z'), execFileSync('git', ['diff', '--name-status', '-z', '--no-renames', 'HEAD^1', 'HEAD'], { cwd: repo, env, stdio: ['ignore', 'pipe', 'pipe'] }));
  writeFileSync(join(root, 'project.json'), JSON.stringify(proj));
  return { root, repo, scratch };
}

function runGate({ root, repo, scratch }, title, facts = {}) {
  // Only the variables git needs; the gate gets the title and the pull request
  // facts the way CI passes them.
  const r = spawnSync(process.execPath, [GATE, '--repo', join(repo, '.git'), '--name-status', join(scratch, 'name-status.z'), '--project', join(root, 'project.json'), '--out', scratch], {
    env: { PATH: process.env.PATH, TMPDIR: process.env.TMPDIR ?? tmpdir(), HOME: root, ...(title === undefined ? {} : { PR_TITLE: title }), ...facts },
    encoding: 'utf8',
  });
  return r;
}

// The two steps after the gate, as the workflow runs them: the bin step only
// when the gate passed, the verdict step always.
// The merged bins the bin step compares with stand in for base/bins.
function runRest({ root, scratch }, gateStatus, existing) {
  const opts = { env: { PATH: process.env.PATH }, encoding: 'utf8' };
  const base = join(root, 'base-bins');
  mkdirSync(base, { recursive: true });
  for (const [name, text] of Object.entries(existing ?? { 'b001.json': JSON.stringify(seed) })) writeFileSync(join(base, name), text);
  const bin = gateStatus === 0 ? spawnSync(process.execPath, [BIN, '--gate', join(scratch, 'gate.json'), '--existing', base, '--out', scratch], opts) : null;
  const final = spawnSync(process.execPath, [FINAL, '--out', scratch, '--stage', 'bin'], opts);
  return { bin, final };
}

test('real git: a single added bin passes and is extracted as data', { skip: !hasGit && (skipGit ? 'git commands disabled for this run' : 'git not installed') }, () => {
  const ctx = makeRepo((repo) => writeFileSync(join(repo, 'bins', 'b002.json'), '{"id":"b002"}'));
  try {
    const r = runGate(ctx, 'b002');
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.match(r.stdout, /^GATE OK: bins\/b002\.json -> b002/m);
    assert.equal(readFileSync(join(ctx.scratch, 'submission.json'), 'utf8'), '{"id":"b002"}');
    const gate = JSON.parse(readFileSync(join(ctx.scratch, 'gate.json'), 'utf8'));
    assert.equal(gate.item_id, 'b002');
  } finally {
    rmSync(ctx.root, { recursive: true, force: true });
  }
});

test('real git: a symlink in the slot is rejected', { skip: !hasGit && (skipGit ? 'git commands disabled for this run' : 'git not installed') }, () => {
  const ctx = makeRepo((repo) => symlinkSync('/etc/passwd', join(repo, 'bins', 'b002.json')));
  try {
    const r = runGate(ctx, 'b002');
    assert.notEqual(r.status, 0);
    assert.match(r.stdout, /^REJECTED: .*regular file/m);
    assert.equal(existsSync(join(ctx.scratch, 'submission.json')), false);
    const v = JSON.parse(readFileSync(join(ctx.scratch, 'verdict.json'), 'utf8'));
    assert.equal(v.accepted, false);
  } finally {
    rmSync(ctx.root, { recursive: true, force: true });
  }
});

test('real git: modifying an existing bin is rejected', { skip: !hasGit && (skipGit ? 'git commands disabled for this run' : 'git not installed') }, () => {
  const ctx = makeRepo((repo) => writeFileSync(join(repo, 'bins', 'b001.json'), '{"id":"b001","x":1}'));
  try {
    const r = runGate(ctx, 'b001');
    assert.notEqual(r.status, 0);
    assert.match(r.stdout, /^REJECTED: .*must be added/m);
  } finally {
    rmSync(ctx.root, { recursive: true, force: true });
  }
});

test('real git: a file name with a command substitution is rejected and nothing runs', { skip: !hasGit && (skipGit ? 'git commands disabled for this run' : 'git not installed') }, () => {
  const ctx = makeRepo((repo) => writeFileSync(join(repo, 'bins', '$(touch PWNED).json'), '{}'));
  try {
    const r = runGate(ctx, 'b002');
    assert.notEqual(r.status, 0);
    assert.match(r.stdout, /^REJECTED: .*path/m);
    assert.equal(existsSync(join(ctx.root, 'PWNED')), false);
    assert.equal(existsSync(join(ctx.scratch, 'PWNED')), false);
    assert.equal(r.stdout.trim().split('\n').filter((l) => l.startsWith('REJECTED')).length, 1);
  } finally {
    rmSync(ctx.root, { recursive: true, force: true });
  }
});

test('real git: two files are rejected', { skip: !hasGit && (skipGit ? 'git commands disabled for this run' : 'git not installed') }, () => {
  const ctx = makeRepo((repo) => {
    writeFileSync(join(repo, 'bins', 'b002.json'), '{}');
    writeFileSync(join(repo, 'package.json'), '{}');
  });
  try {
    const r = runGate(ctx, 'b002');
    assert.notEqual(r.status, 0);
    assert.match(r.stdout, /^REJECTED: .*exactly one file/m);
  } finally {
    rmSync(ctx.root, { recursive: true, force: true });
  }
});

test('gate CLI fails closed when the title is missing', { skip: !hasGit && (skipGit ? 'git commands disabled for this run' : 'git not installed') }, () => {
  const ctx = makeRepo((repo) => writeFileSync(join(repo, 'bins', 'b002.json'), '{}'));
  try {
    const r = runGate(ctx, undefined);
    assert.notEqual(r.status, 0);
    assert.match(r.stdout, /^REJECTED: /m);
  } finally {
    rmSync(ctx.root, { recursive: true, force: true });
  }
});

// Removals by the desk.
const DESK_BOT_ID = '363262555';
const withBot = { ...project, desk_bot_id: Number(DESK_BOT_ID) };
const deskEnv = () => ({ PR_AUTHOR_ID: DESK_BOT_ID, PR_HEAD_REPO: 'loopfunder/bin-library', PR_BASE_REPO: 'loopfunder/bin-library', PR_HEAD_REF: 'desk/remove-b001-0a1b2c3d' });
const removeP001 = (repo) => rmSync(join(repo, 'bins', 'b001.json'));

test('real git: a removal by the desk is accepted end to end (gate, bin step, verdict)', { skip: !hasGit && (skipGit ? 'git commands disabled for this run' : 'git not installed') }, () => {
  const ctx = makeRepo(removeP001, withBot);
  try {
    const r = runGate(ctx, 'remove b001', deskEnv());
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.match(r.stdout, /^GATE OK: removal of bins\/b001\.json -> b001$/m);
    const gate = JSON.parse(readFileSync(join(ctx.scratch, 'gate.json'), 'utf8'));
    assert.equal(gate.kind, 'remove');
    assert.equal(gate.path, 'bins/b001.json');
    assert.equal(gate.item_id, 'b001');
    assert.equal(gate.file, undefined, 'nothing is extracted for a removal');
    assert.equal(existsSync(join(ctx.scratch, 'submission.json')), false);
    const { bin, final } = runRest(ctx, r.status);
    assert.equal(bin.status, 0, bin.stdout + bin.stderr);
    assert.match(bin.stdout, /^ACCEPTED: b001 \(desk removal\)$/m);
    const v = JSON.parse(readFileSync(join(ctx.scratch, 'verdict.json'), 'utf8'));
    assert.deepEqual([v.stage, v.accepted, v.item_id], ['bin', true, 'b001']);
    assert.equal(final.status, 0, final.stdout + final.stderr);
    assert.match(final.stdout, /^ACCEPTED: b001$/m);
  } finally {
    rmSync(ctx.root, { recursive: true, force: true });
  }
});

test('real git: a removal fails the check when any one condition fails', { skip: !hasGit && (skipGit ? 'git commands disabled for this run' : 'git not installed') }, () => {
  const cases = [
    ['wrong author id', withBot, { PR_AUTHOR_ID: '1' }, /author/],
    ['missing desk_bot_id', project, {}, /desk_bot_id/],
    ['a fork as head', withBot, { PR_HEAD_REPO: 'mallory/bin-library' }, /head repository/],
    ['a branch not starting with desk/remove-', withBot, { PR_HEAD_REF: 'remove-b001' }, /branch/],
    ['facts missing from env', withBot, { PR_AUTHOR_ID: undefined, PR_HEAD_REPO: undefined, PR_BASE_REPO: undefined, PR_HEAD_REF: undefined }, /author/],
    ['a malformed author id', withBot, { PR_AUTHOR_ID: `${DESK_BOT_ID}\n::error::forged` }, /author/],
    ['a malformed branch', withBot, { PR_HEAD_REF: 'desk/remove-$(touch PWNED)' }, /branch/],
  ];
  for (const [name, proj, override, reason] of cases) {
    const ctx = makeRepo(removeP001, proj);
    try {
      const env = { ...deskEnv(), ...override };
      for (const k of Object.keys(env)) if (env[k] === undefined) delete env[k];
      const r = runGate(ctx, 'b001', env);
      assert.notEqual(r.status, 0, name);
      assert.match(r.stdout, reason, name);
      assert.equal(r.stdout.trim().split('\n').filter((l) => l.startsWith('REJECTED')).length, 1, name);
      assert.ok(!/^::/m.test(r.stdout), `${name}: no workflow command can be started from the output`);
      assert.equal(existsSync(join(ctx.scratch, 'gate.json')), false, name);
      assert.equal(existsSync(join(ctx.root, 'PWNED')), false);
      const { final } = runRest(ctx, r.status);
      assert.notEqual(final.status, 0, name);
      assert.match(final.stdout, /^REJECTED: /m);
    } finally {
      rmSync(ctx.root, { recursive: true, force: true });
    }
  }
});

test('real git: two deleted files, a deleted non-slot file, and a delete plus an add are rejected', { skip: !hasGit && (skipGit ? 'git commands disabled for this run' : 'git not installed') }, () => {
  const cases = [
    ['two deleted files', (repo) => (writeFileSync(join(repo, 'bins', 'b002.json'), '{}'), null), (repo) => (rmSync(join(repo, 'bins', 'b001.json')), rmSync(join(repo, 'bins', 'b002.json'))), /exactly one file/],
    ['a deleted file outside a slot', (repo) => writeFileSync(join(repo, 'NOTES.md'), 'x'), (repo) => rmSync(join(repo, 'NOTES.md')), /not a slot/],
    ['a delete plus an add', null, (repo) => (rmSync(join(repo, 'bins', 'b001.json')), writeFileSync(join(repo, 'bins', 'b002.json'), '{}')), /exactly one file/],
  ];
  for (const [name, extraBase, change, reason] of cases) {
    // Extra base files go in as a first pull request commit merged before the real one.
    const ctx = makeRepo((repo, git) => {
      if (extraBase) {
        extraBase(repo);
        git('add', '-A');
        git('commit', '-q', '-m', 'more base');
        git('checkout', '-q', 'main');
        git('merge', '-q', '--ff-only', 'pr');
        git('checkout', '-q', 'pr');
      }
      change(repo);
    }, withBot);
    try {
      const r = runGate(ctx, 'b001', deskEnv());
      assert.notEqual(r.status, 0, name);
      assert.match(r.stdout, reason, name);
      const { final } = runRest(ctx, r.status);
      assert.notEqual(final.status, 0, name);
    } finally {
      rmSync(ctx.root, { recursive: true, force: true });
    }
  }
});

test('real git: an added bin passes end to end exactly as before, with the desk facts present or absent', { skip: !hasGit && (skipGit ? 'git commands disabled for this run' : 'git not installed') }, () => {
  const bin = JSON.stringify({ ...seed, id: 'b014', grid: [2,1],
    pockets: [{ x:28,y:32,width:355,length:346,radius:22,depth:136 },
      { x:424,y:29,width:378,length:356,radius:58,depth:130 }], height:3 });
  for (const facts of [{}, deskEnv(), { PR_AUTHOR_ID: 'junk', PR_HEAD_REPO: 'mallory/fork', PR_BASE_REPO: '', PR_HEAD_REF: 'main' }]) {
    const ctx = makeRepo((repo) => writeFileSync(join(repo, 'bins', 'b014.json'), bin), withBot);
    try {
      const r = runGate(ctx, 'b014', facts);
      assert.equal(r.status, 0, r.stdout + r.stderr);
      assert.match(r.stdout, /^GATE OK: bins\/b014\.json -> b014/m);
      assert.equal(JSON.parse(readFileSync(join(ctx.scratch, 'gate.json'), 'utf8')).kind, 'add');
      const rest = runRest(ctx, r.status);
      assert.equal(rest.bin.status, 0, rest.bin.stdout);
      assert.equal(rest.final.status, 0, rest.final.stdout);
      assert.match(rest.final.stdout, /^ACCEPTED: b014$/m);
      // and the title rule still applies
      const bad = runGate(ctx, 'b003', facts);
      assert.notEqual(bad.status, 0);
      assert.match(bad.stdout, /title/);
    } finally {
      rmSync(ctx.root, { recursive: true, force: true });
    }
  }
});

test('real git: a reflected and renamed copy passes the gate but fails the check', { skip: !hasGit && (skipGit ? 'git commands disabled for this run' : 'git not installed') }, () => {
  const copy = { ...seed, id: 'b004', title: 'New name',
    pockets: seed.pockets.map(p => ({ ...p, x: 415 - p.x - p.width })) };
  const ctx = makeRepo(repo => writeFileSync(join(repo, 'bins', 'b004.json'), JSON.stringify(copy)));
  try {
    const r = runGate(ctx, 'b004');
    assert.equal(r.status, 0, r.stdout + r.stderr);
    const { bin, final } = runRest(ctx, r.status);
    assert.notEqual(bin.status, 0, bin.stdout);
    assert.match(bin.stdout, /^REJECTED: copy of b001/m);
    assert.notEqual(final.status, 0, final.stdout);
    assert.match(final.stdout, /^REJECTED: copy of b001/m);
  } finally {
    rmSync(ctx.root, { recursive: true, force: true });
  }
});

test('the bin step refuses a gate.json of an unknown kind', () => {
  const root = mkdtempSync(join(tmpdir(), 'desk-bin-'));
  try {
    for (const gate of [{ kind: 'weird', item_id: 'b001' }, { kind: 'remove', item_id: 'b001' }, { kind: 'remove', path: 'bins/b001.json' }]) {
      writeFileSync(join(root, 'gate.json'), JSON.stringify(gate));
      const r = spawnSync(process.execPath, [BIN, '--gate', join(root, 'gate.json'), '--out', root], { env: { PATH: process.env.PATH }, encoding: 'utf8' });
      assert.notEqual(r.status, 0, JSON.stringify(gate));
      assert.match(r.stdout, /^REJECTED: /m);
      assert.equal(JSON.parse(readFileSync(join(root, 'verdict.json'), 'utf8')).accepted, false);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
