// The bin list credits the commit that added each file as it exists now. A
// bin can be removed by the desk and later added again by someone else; the
// credit must follow the most recent addition, not the first one ever.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { addedBy, authorFrom, binAdditions, buildBinsIndex } from '../tools/registry/build-bins-index.mjs';

const skipGit = process.env.DESK_TEST_NO_GIT === '1';
const hasGit = !skipGit && spawnSync('git', ['--version']).status === 0;

function makeRepo() {
  const root = mkdtempSync(join(tmpdir(), 'registry-git-'));
  const repo = join(root, 'repo');
  mkdirSync(join(repo, 'bins'), { recursive: true });
  const git = (email, name, date, ...args) =>
    execFileSync('git', ['-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', ...args], {
      cwd: repo,
      env: { PATH: process.env.PATH, HOME: root, GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_NAME: name, GIT_AUTHOR_EMAIL: email, GIT_COMMITTER_NAME: name, GIT_COMMITTER_EMAIL: email, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date },
      stdio: ['ignore', 'pipe', 'pipe'],
    }).toString();
  git('t@example.invalid', 't', '2026-01-01T00:00:00Z', 'init', '-q', '-b', 'main', '--template=');
  return { root, repo, git };
}

const ALICE = '11+alice@users.noreply.github.com';
const BOB = '22+bob@users.noreply.github.com';
const DESK = '363262555+loopfunder-desk[bot]@users.noreply.github.com';

test('real git: a bin removed by the desk and added again is credited to the newest adder', { skip: !hasGit && (skipGit ? 'git commands disabled for this run' : 'git not installed') }, () => {
  const { root, repo, git } = makeRepo();
  try {
    const commit = (email, name, date, msg) => (git(email, name, date, 'add', '-A'), git(email, name, date, 'commit', '-q', '-m', msg));
    writeFileSync(join(repo, 'bins', 'b004.json'), '{"id":"b004","v":1}');
    commit(ALICE, 'Alice', '2026-02-01T00:00:00Z', 'b004 (#1)');
    assert.equal(authorFrom(addedBy('b004.json', repo)), 'alice');

    rmSync(join(repo, 'bins', 'b004.json'));
    commit(DESK, 'loopfunder-desk[bot]', '2026-03-01T00:00:00Z', 'Remove b004 (#2)');
    writeFileSync(join(repo, 'bins', 'b004.json'), '{"id":"b004","v":2}');
    // Credit follows history, not dates: a re-adding commit with an earlier date is still the newest addition.
    commit(BOB, 'Bob', '2026-01-15T00:00:00Z', 'b004 (#3)');
    assert.equal(authorFrom(addedBy('b004.json', repo)), 'bob');

    rmSync(join(repo, 'bins', 'b004.json'));
    commit(DESK, 'loopfunder-desk[bot]', '2026-04-01T00:00:00Z', 'Remove b004 (#4)');
    writeFileSync(join(repo, 'bins', 'b004.json'), '{"id":"b004","v":3}');
    commit(DESK, 'loopfunder-desk[bot]', '2026-05-01T00:00:00Z', 'b004 (#5)\n\nBuilder: ~carol');
    assert.equal(authorFrom(addedBy('b004.json', repo)), '~carol');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('real git: a bin never removed keeps its only adder, and a missing file gives no author', { skip: !hasGit && (skipGit ? 'git commands disabled for this run' : 'git not installed') }, () => {
  const { root, repo, git } = makeRepo();
  try {
    writeFileSync(join(repo, 'bins', 'b004.json'), '{}');
    git(ALICE, 'Alice', '2026-02-01T00:00:00Z', 'add', '-A');
    git(ALICE, 'Alice', '2026-02-01T00:00:00Z', 'commit', '-q', '-m', 'b004 (#1)');
    writeFileSync(join(repo, 'bins', 'b004.json'), '{"edited":true}');
    git(BOB, 'Bob', '2026-03-01T00:00:00Z', 'commit', '-q', '-am', 'edit b004');
    assert.equal(authorFrom(addedBy('b004.json', repo)), 'alice', 'an edit is not an addition');
    assert.deepEqual(addedBy('b099.json', repo), {});
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('real git: binAdditions tracks first-parent publication order and replacement recency', { skip: !hasGit && (skipGit ? 'git commands disabled for this run' : 'git not installed') }, () => {
  const { root, repo, git } = makeRepo();
  try {
    const commit = (email, name, date, msg) => (git(email, name, date, 'add', '-A'), git(email, name, date, 'commit', '-q', '-m', msg));
    writeFileSync(join(repo, 'bins', 'b001.json'), '{"id":"b001"}');
    writeFileSync(join(repo, 'bins', 'b002.json'), '{"id":"b002"}');
    commit(ALICE, 'Alice', '2026-02-01T00:00:00Z', 'seeds');
    writeFileSync(join(repo, 'bins', 'b004.json'), '{"id":"b004","v":1}');
    commit(ALICE, 'Alice', '2026-02-02T00:00:00Z', 'b004 (#1)');
    writeFileSync(join(repo, 'bins', 'b015.json'), '{"id":"b015"}');
    commit(BOB, 'Bob', '2026-02-03T00:00:00Z', 'b015 (#2)');
    rmSync(join(repo, 'bins', 'b004.json'));
    commit(DESK, 'loopfunder-desk[bot]', '2026-02-04T00:00:00Z', 'Remove b004');
    writeFileSync(join(repo, 'bins', 'b004.json'), '{"id":"b004","v":2}');
    commit(DESK, 'loopfunder-desk[bot]', '2026-02-05T00:00:00Z', 'b004 (#3)\n\nBuilder: ~carol');

    const orders = binAdditions(repo);
    assert.equal(orders.get('b001.json'), orders.get('b002.json'));
    assert.ok(orders.get('b015.json') > orders.get('b001.json'));
    assert.ok(orders.get('b004.json') > orders.get('b015.json'), 'a replacement receives a newer publication order');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('buildBinsIndex marks exact legacy bytes as early and post-floor or replaced bytes as current', async () => {
  const { readFileSync } = await import('node:fs');
  const read = name => readFileSync(new URL('../bins/' + name, import.meta.url), 'utf8');
  const b001 = read('b001.json');
  const b004 = read('b004.json');
  const b028 = read('b028.json');
  const replacedB004 = JSON.stringify({
    id: 'b004', title: 'Replacement Washer Scoop', holds: 'Small M3 washers',
    grid: [1, 1], height: 2,
    pockets: [{ x: 26, y: 26, width: 363, length: 363, radius: 100, depth: 72 }],
  });
  const { index } = buildBinsIndex([
    { file: 'b001.json', text: b001, commit: '2c469d796b73e1ed4705bbdfcaa1db338a6d6ad7', email: 'msanchezgrice@users.noreply.github.com', publication_order: 1 },
    { file: 'b004.json', text: b004, email: DESK, message: 'b004 (#3)\n\nBuilder: ~sol-seed-c', publication_order: 3 },
    { file: 'b028.json', text: b028, email: DESK, message: 'b028 (#8)\n\nBuilder: ~sol-seed-c', publication_order: 8 },
  ]);
  const byId = new Map(index.bins.map(row => [row.id, row]));
  assert.equal(byId.get('b001').floor, 'early');
  assert.equal(byId.get('b001').displayAuthor, '@msanchezgrice');
  assert.equal(byId.get('b004').floor, 'early');
  assert.equal(byId.get('b004').displayAuthor, '~sol-seed-c');
  assert.equal(byId.get('b028').floor, 'current');
  assert.equal(byId.get('b028').publication_order, 8);

  const replaced = buildBinsIndex([
    { file: 'b004.json', text: replacedB004, email: DESK, message: 'b004 (#9)\n\nBuilder: ~new-maker', publication_order: 9 },
  ]);
  assert.equal(replaced.index.bins[0].floor, 'current');
  assert.equal(replaced.index.bins[0].displayAuthor, '~new-maker');
});
