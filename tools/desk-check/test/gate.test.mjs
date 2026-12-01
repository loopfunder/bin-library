// Hostile cases for the pull request gate. Every case here is something a
// stranger's pull request can do, because the author controls the file name,
// the file contents, the file mode and the title.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { evaluateGate, parseNameStatusZ } from '../gate.mjs';
import { isSafePath, globMatch, matchSlot, validateProject } from '../lib/common.mjs';

const project = {
  slug: 'test-project',
  check_name: 'desk-check',
  slots: [
    {
      pattern: '^bins/(?<item>b0(?:0[1-9]|[12][0-9]|3[0-3]))\\.json$',
      item_id: '{item}',
      max_bytes: 64,
    },
  ],
  protected: ['tools/**', '.github/**', 'desk/**', 'tests/**', 'package.json', 'bins/index.json'],
};

// A fake of the read-only git questions the gate asks.
function fakeGit({ head = {}, base = [] } = {}) {
  const blobs = new Map();
  const entries = new Map();
  let n = 0;
  for (const [path, spec] of Object.entries(head)) {
    const oid = `oid${++n}`;
    const content = Buffer.isBuffer(spec.content) ? spec.content : Buffer.from(spec.content ?? '{}');
    blobs.set(oid, { content, size: spec.size ?? content.length });
    entries.set(path, { mode: spec.mode ?? '100644', type: spec.type ?? 'blob', oid });
  }
  const reads = [];
  return {
    reads,
    entryAt: (path) => entries.get(path) ?? null,
    existsOnBase: (path) => base.includes(path),
    size: (oid) => blobs.get(oid).size,
    read: (oid) => {
      reads.push(oid);
      return blobs.get(oid).content;
    },
  };
}

const z = (...parts) => parts.join('\0') + '\0';

function run({ nameStatus, title = 'b004', head, base } = {}) {
  const git = fakeGit({ head, base });
  return { result: evaluateGate({ project, nameStatus, title, git }), git };
}

test('accepts exactly one new bin file in its slot', () => {
  const { result } = run({
    nameStatus: z('A', 'bins/b004.json'),
    head: { 'bins/b004.json': { content: '{"id":"b004"}' } },
  });
  assert.equal(result.ok, true, result.reason);
  assert.equal(result.path, 'bins/b004.json');
  assert.equal(result.itemId, 'b004');
  assert.equal(result.bytes.toString(), '{"id":"b004"}');
});

test('rejects two files', () => {
  const { result } = run({
    nameStatus: z('A', 'bins/b004.json', 'A', 'bins/b005.json'),
    head: { 'bins/b004.json': {}, 'bins/b005.json': {} },
  });
  assert.equal(result.ok, false);
  assert.match(result.reason, /exactly one file/);
});

test('rejects a slot file plus a sneaky change elsewhere', () => {
  const { result } = run({
    nameStatus: z('A', 'bins/b004.json', 'M', '.github/workflows/desk-check.yml'),
    head: { 'bins/b004.json': {} },
  });
  assert.equal(result.ok, false);
  assert.match(result.reason, /exactly one file \(found 2\)/);
});

test('rejects an empty change', () => {
  const { result } = run({ nameStatus: '' });
  assert.equal(result.ok, false);
  assert.match(result.reason, /no files/);
});

test('rejects a modified file', () => {
  const { result } = run({
    nameStatus: z('M', 'bins/b004.json'),
    head: { 'bins/b004.json': {} },
  });
  assert.equal(result.ok, false);
  assert.match(result.reason, /must be added/);
});

test('rejects a deleted file from an ordinary pull request', () => {
  const { result } = run({ nameStatus: z('D', 'bins/b001.json'), base: ['bins/b001.json'] });
  assert.equal(result.ok, false);
  assert.match(result.reason, /removal/);
});

test('rejects a rename or type change status', () => {
  for (const ns of [z('R100', 'bins/b001.json', 'bins/b004.json'), z('T', 'bins/b004.json')]) {
    const { result } = run({ nameStatus: ns, head: { 'bins/b004.json': {} } });
    assert.equal(result.ok, false, ns);
  }
});

test('rejects paths with ..', () => {
  for (const path of ['bins/../bins/b004.json', 'bins/..b004.json', '../b004.json']) {
    const { result } = run({ nameStatus: z('A', path), head: { [path]: {} } });
    assert.equal(result.ok, false, path);
    assert.match(result.reason, /path/);
  }
});

test('rejects shell metacharacters and whitespace in the path', () => {
  const nasty = [
    'bins/b004.json;rm -rf ~',
    'bins/$(id).json',
    'bins/`id`.json',
    'bins/b004.json\nbins/b005.json',
    'bins/b004 .json',
    "bins/b004'.json",
    'bins/b004.json|tee',
    'bins/*.json',
    'bins/b004.json\\',
    'bins/p' + String.fromCharCode(0xf6) + '004.json',
  ];
  for (const path of nasty) {
    const { result, git } = run({ nameStatus: z('A', path), head: { [path]: {} } });
    assert.equal(result.ok, false, JSON.stringify(path));
    assert.match(result.reason, /path/);
    assert.equal(git.reads.length, 0, 'never reads the blob of a rejected path');
    assert.ok(!result.reason.includes('\n'), 'reason is one line');
  }
});

test('rejects a leading slash, a leading dash and empty segments', () => {
  for (const path of ['/bins/b004.json', '-bins/b004.json', 'bins/-b004.json', 'bins//b004.json', 'bins/b004.json/']) {
    const { result } = run({ nameStatus: z('A', path), head: { [path]: {} } });
    assert.equal(result.ok, false, path);
  }
});

test('rejects protected paths even if a slot pattern were too loose', () => {
  const loose = { ...project, slots: [{ pattern: '^(?<item>.+)$', item_id: 'x', max_bytes: 64 }] };
  const git = fakeGit({ head: { '.github/workflows/evil.yml': {} } });
  const result = evaluateGate({ project: loose, nameStatus: z('A', '.github/workflows/evil.yml'), title: 'x', git });
  assert.equal(result.ok, false);
  assert.match(result.reason, /protected/);
});

test('rejects paths outside every slot', () => {
  for (const path of ['bins/b034.json', 'bins/b000.json', 'bins/B004.json', 'bins/b004.json.js', 'bins/index.json', 'README.md']) {
    const { result } = run({ nameStatus: z('A', path), head: { [path]: {} } });
    assert.equal(result.ok, false, path);
  }
});

test('rejects a symlink, a submodule and an executable file', () => {
  for (const [mode, type] of [['120000', 'blob'], ['160000', 'commit'], ['100755', 'blob'], ['040000', 'tree']]) {
    const { result, git } = run({
      nameStatus: z('A', 'bins/b004.json'),
      head: { 'bins/b004.json': { mode, type } },
    });
    assert.equal(result.ok, false, mode);
    assert.match(result.reason, /regular file/);
    assert.equal(git.reads.length, 0);
  }
});

test('rejects an oversized file before reading it', () => {
  const { result, git } = run({
    nameStatus: z('A', 'bins/b004.json'),
    head: { 'bins/b004.json': { content: 'x'.repeat(65) } },
  });
  assert.equal(result.ok, false);
  assert.match(result.reason, /too large/);
  assert.equal(git.reads.length, 0);
});

test('rejects a blob whose content is larger than its reported size', () => {
  const { result } = run({
    nameStatus: z('A', 'bins/b004.json'),
    head: { 'bins/b004.json': { content: 'x'.repeat(65), size: 10 } },
  });
  assert.equal(result.ok, false);
});

test('rejects invalid UTF-8, NUL bytes and a byte order mark', () => {
  const bad = [
    Buffer.from([0x7b, 0xff, 0xfe, 0x7d]),
    Buffer.from([0xc0, 0xaf]), // overlong '/'
    Buffer.from([0xed, 0xa0, 0x80]), // UTF-16 surrogate
    Buffer.from('{"a":"\u0000"}'),
    Buffer.from([0xef, 0xbb, 0xbf, 0x7b, 0x7d]),
  ];
  for (const content of bad) {
    const { result } = run({ nameStatus: z('A', 'bins/b004.json'), head: { 'bins/b004.json': { content } } });
    assert.equal(result.ok, false, content.toString('hex'));
    assert.match(result.reason, /UTF-8|NUL|byte order/);
  }
});

test('rejects a slot path that already exists on base', () => {
  const { result } = run({
    nameStatus: z('A', 'bins/b004.json'),
    head: { 'bins/b004.json': {} },
    base: ['bins/b004.json'],
  });
  assert.equal(result.ok, false);
  assert.match(result.reason, /already exists/);
});

test('rejects a title that is not the item id', () => {
  for (const title of ['b005', 'P004', 'b004 please merge', 'b004\n::error::forged', '', 'Lease: x']) {
    const { result } = run({ nameStatus: z('A', 'bins/b004.json'), head: { 'bins/b004.json': {} }, title });
    assert.equal(result.ok, false, JSON.stringify(title));
    assert.match(result.reason, /title/);
    assert.ok(!result.reason.includes('\n'));
  }
});

test('requires literal title equality, including surrounding whitespace', () => {
  for (const title of [' b004', 'b004 ', '\tb004', 'b004\n']) {
    const { result, git } = run({ nameStatus: z('A', 'bins/b004.json'), head: { 'bins/b004.json': {} }, title });
    assert.equal(result.ok, false);
    assert.match(result.reason, /title/);
    assert.equal(git.reads.length, 0);
  }
});

test('rejects a file the merge ref does not contain', () => {
  const { result } = run({ nameStatus: z('A', 'bins/b004.json'), head: {} });
  assert.equal(result.ok, false);
});

test('parseNameStatusZ refuses malformed input', () => {
  assert.throws(() => parseNameStatusZ('A\0'));
  assert.throws(() => parseNameStatusZ('A bins/b004.json\n'));
  assert.deepEqual(parseNameStatusZ(z('A', 'a', 'M', 'b')), [
    { status: 'A', path: 'a' },
    { status: 'M', path: 'b' },
  ]);
});

test('the change-list reader and parser enforce their input budget', () => {
  const atLimit = z('M', 'a'.repeat(4093));
  assert.equal(atLimit.length, 4096);
  assert.equal(parseNameStatusZ(atLimit).length, 1);
  // One byte beyond the budget, with no valid record and thus no repository lookup.
  const data = ' '.repeat(4097);
  assert.throws(() => parseNameStatusZ(data), /too large to verify/);
  const dir = mkdtempSync(join(tmpdir(), 'bin-change-list-'));
  try {
    const path = join(dir, 'changes.z');
    writeFileSync(path, data);
    const gate = fileURLToPath(new URL('../gate.mjs', import.meta.url));
    const config = fileURLToPath(new URL('../../../desk/project.json', import.meta.url));
    const result = spawnSync(process.execPath, [gate, '--repo', dir, '--name-status', path,
      '--project', config, '--out', dir], { encoding: 'utf8', env: { PATH: '' } });
    assert.equal(result.status, 1, result.stderr);
    const verdict = JSON.parse(readFileSync(join(dir, 'verdict.json')));
    assert.equal(verdict.accepted, false);
    assert.match(verdict.reason, /^could not inspect the pull request \(change list is too large to verify/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('path helpers', () => {
  assert.equal(isSafePath('bins/b004.json'), null);
  assert.notEqual(isSafePath('a'.repeat(201)), null);
  assert.equal(globMatch('tools/**', 'tools/desk-check/gate.mjs'), true);
  assert.equal(globMatch('tools/**', 'toolsx/a'), false);
  assert.equal(globMatch('package.json', 'package.json'), true);
  assert.equal(globMatch('*.md', 'README.md'), true);
  assert.equal(globMatch('*.md', 'docs/README.md'), false);
  assert.deepEqual(matchSlot(project, 'bins/b033.json')?.itemId, 'b033');
  assert.equal(matchSlot(project, 'bins/b034.json'), null);
});

// Removals. The desk's GitHub App removes a merged bin by opening a pull
// request from a desk/remove-* branch of this repository that deletes exactly
// one slot file. The four facts arrive as untrusted strings through env.
const DESK_BOT_ID = 363262555;
const withBot = { ...project, desk_bot_id: DESK_BOT_ID };
const deskFacts = () => ({ authorId: String(DESK_BOT_ID), headRepo: 'loopfunder/bin-library', baseRepo: 'loopfunder/bin-library', headRef: 'desk/remove-b012-0a1b2c3d' });

function runRemoval({ nameStatus = z('D', 'bins/b012.json'), facts = deskFacts(), proj = withBot, base = ['bins/b012.json'], head = {} } = {}) {
  const git = fakeGit({ head, base });
  return { result: evaluateGate({ project: proj, nameStatus, title: 'anything', pr: facts, git }), git };
}

test('removal: one deleted slot file, opened by the desk from its own branch, is accepted without reading content', () => {
  const { result, git } = runRemoval();
  assert.equal(result.ok, true, result.reason);
  assert.equal(result.kind, 'remove');
  assert.equal(result.path, 'bins/b012.json');
  assert.equal(result.itemId, 'b012');
  assert.equal(result.bytes, undefined);
  assert.equal(git.reads.length, 0, 'never reads a blob for a removal');
});

test('removal: rejected when the author is not the desk', () => {
  for (const authorId of ['363262556', '1', '36326255']) {
    const { result } = runRemoval({ facts: { ...deskFacts(), authorId } });
    assert.equal(result.ok, false, authorId);
    assert.match(result.reason, /author/);
  }
});

test('removal: rejected when desk/project.json has no desk_bot_id', () => {
  const { result } = runRemoval({ proj: project });
  assert.equal(result.ok, false);
  assert.match(result.reason, /desk_bot_id/);
});

test('removal: rejected when the head is a fork', () => {
  for (const headRepo of ['mallory/bin-library', 'loopfunder/bin-library-fork', 'Loopfunder/Bin-Library']) {
    const { result } = runRemoval({ facts: { ...deskFacts(), headRepo } });
    assert.equal(result.ok, false, headRepo);
    assert.match(result.reason, /head repository/);
  }
});

test('removal: rejected when the branch does not start with desk/remove-', () => {
  for (const headRef of ['main', 'remove-b012', 'desk/add-b012', 'desks/remove-b012', 'x/desk/remove-b012']) {
    const { result } = runRemoval({ facts: { ...deskFacts(), headRef } });
    assert.equal(result.ok, false, headRef);
    assert.match(result.reason, /branch/);
  }
});

test('removal: the branch names the same slot as the deletion, with an optional suffix', () => {
  for (const headRef of ['desk/remove-b013', 'desk/remove-b013-0a1b2c3d', 'desk/remove-b0123', 'desk/remove-b012-']) {
    const { result } = runRemoval({ facts: { ...deskFacts(), headRef } });
    assert.equal(result.ok, false, headRef);
    assert.match(result.reason, /branch/);
  }
  assert.equal(runRemoval({ facts: { ...deskFacts(), headRef: 'desk/remove-b012' } }).result.ok, true);
});

test('removal: rejected when two files are deleted', () => {
  const { result } = runRemoval({ nameStatus: z('D', 'bins/b012.json', 'D', 'bins/b013.json'), base: ['bins/b012.json', 'bins/b013.json'] });
  assert.equal(result.ok, false);
  assert.match(result.reason, /removal must delete exactly one file.*found 2/);
});

test('removal: rejected when the deleted file is outside every slot', () => {
  for (const path of ['README.md', 'bins/b034.json', 'bins/index.json', 'docs/FORMAT.md', 'tools/desk-check/gate.mjs', '.github/workflows/desk-check.yml', 'desk/project.json']) {
    const { result } = runRemoval({ nameStatus: z('D', path), base: [path] });
    assert.equal(result.ok, false, path);
    assert.match(result.reason, /not a slot|protected/, path);
  }
});

test('removal: rejected when a delete comes with an add or an edit', () => {
  for (const ns of [z('D', 'bins/b012.json', 'A', 'bins/b013.json'), z('A', 'bins/b013.json', 'D', 'bins/b012.json'), z('D', 'bins/b012.json', 'M', 'tools/desk-check/gate.mjs')]) {
    const { result, git } = runRemoval({ nameStatus: ns, head: { 'bins/b013.json': {} } });
    assert.equal(result.ok, false, ns);
    assert.match(result.reason, /removal must delete exactly one file and change nothing else/);
    assert.equal(git.reads.length, 0);
  }
});

test('removal: rejected when the file is still in the merge commit or was never on base', () => {
  assert.equal(runRemoval({ head: { 'bins/b012.json': {} } }).result.ok, false);
  assert.equal(runRemoval({ base: [] }).result.ok, false);
});

test('removal: malformed facts are rejected with a reason, never thrown on', () => {
  const bad = {
    authorId: [undefined, null, '', ' 363262555', '363262555 ', '363262555\n', '+363262555', '0363262555', '363262555.0', '3.6e8', '-363262555', '0x15a8a0db', '1'.repeat(25), 363262555, ['363262555'], { toString: () => '363262555' }],
    headRepo: [undefined, null, '', 'loopfunder', 'loopfunder/', '/bin-library', 'loopfunder/bin-library/x', 'loopfunder/bin library', 'loopfunder/bin-library\n', 'loopfunder/$(id)', 'a'.repeat(40) + '/x', 42],
    baseRepo: [undefined, '', 'loopfunder', 'loopfunder/bin-library;id', 'loopfunder/bin-library\n'],
    headRef: [undefined, null, '', 'desk/remove-', 'desk/remove-P012', 'desk/remove-b012/x', 'desk/remove-b012\n', 'desk/remove-b012 ', 'desk/remove-b_012', 'desk/remove-..', 'refs/heads/desk/remove-b012', `desk/remove-${'a'.repeat(81)}`, 42],
  };
  for (const [key, values] of Object.entries(bad)) {
    for (const v of values) {
      let out;
      assert.doesNotThrow(() => (out = runRemoval({ facts: { ...deskFacts(), [key]: v } }).result), `${key}=${String(v)}`);
      assert.equal(out.ok, false, `${key}=${JSON.stringify(v)}`);
      assert.ok(typeof out.reason === 'string' && !out.reason.includes('\n'), 'reason is one line');
    }
  }
  // No facts at all (an old workflow, or a caller that passes none).
  const git = fakeGit({ base: ['bins/b012.json'] });
  assert.equal(evaluateGate({ project: withBot, nameStatus: z('D', 'bins/b012.json'), title: '', git }).ok, false);
  // The longest allowed branch name is accepted.
  assert.equal(runRemoval({ facts: { ...deskFacts(), headRef: `desk/remove-b012-${'a'.repeat(75)}` } }).result.ok, true);
});

test('an added bin behaves exactly as before, with the desk facts present or absent', () => {
  const head = { 'bins/b004.json': { content: '{"id":"b004"}' } };
  for (const facts of [undefined, deskFacts(), { authorId: '1', headRepo: 'mallory/fork', baseRepo: 'loopfunder/bin-library', headRef: 'main' }, { authorId: 'x\ny', headRepo: '', baseRepo: '', headRef: '' }]) {
    for (const proj of [project, withBot]) {
      const git = fakeGit({ head });
      const result = evaluateGate({ project: proj, nameStatus: z('A', 'bins/b004.json'), title: 'b004', pr: facts, git });
      assert.equal(result.ok, true, result.reason);
      assert.equal(result.kind, 'add');
      assert.equal(result.bytes.toString(), '{"id":"b004"}');
      const bad = evaluateGate({ project: proj, nameStatus: z('A', 'bins/b004.json'), title: 'b005', pr: facts, git: fakeGit({ head }) });
      assert.equal(bad.ok, false);
      assert.match(bad.reason, /title/);
    }
  }
  // Even the desk cannot add through a removal: an add still needs the title and is checked as a bin.
  const { result } = run({ nameStatus: z('M', 'bins/b004.json'), head });
  assert.match(result.reason, /must be added/);
});

test('desk_bot_id in desk/project.json must be a positive integer when present', () => {
  assert.doesNotThrow(() => validateProject(withBot));
  assert.doesNotThrow(() => validateProject(project));
  for (const id of ['363262555', 0, -1, 1.5, null, true, 2 ** 53]) {
    assert.throws(() => validateProject({ ...project, desk_bot_id: id }), /desk_bot_id/, String(id));
  }
});
