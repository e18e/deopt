import { spawn } from 'node:child_process';
import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import assert from 'node:assert/strict';
import { groupByFileAndLocation, processLog } from '../dist/main.js';

const dirname = path.dirname(fileURLToPath(import.meta.url));
const packageRoot = path.join(dirname, '..');
const repoRoot = path.join(packageRoot, '../..');

async function groupedLog(scriptPath, { icStateChangesOnly = true } = {}) {
  const logDir = await mkdtemp(path.join(tmpdir(), 'deopt-test-'));
  const logFile = path.join(logDir, 'v8.log');

  try {
    await new Promise((resolve, reject) => {
      const child = spawn(
        process.execPath,
        [
          '--log-ic',
          '--log-deopt',
          '--log-code',
          '--no-logfile-per-isolate',
          `--logfile=${logFile}`,
          scriptPath,
        ],
        { stdio: 'ignore' },
      );
      child.once('error', reject);
      child.once('exit', (code) =>
        code === 0
          ? resolve()
          : reject(new Error(`script exited with ${code}`)),
      );
    });

    const groupedByFile = await processLog(logFile, { icStateChangesOnly });
    return groupByFileAndLocation(groupedByFile);
  } finally {
    await rm(logDir, { recursive: true, force: true });
  }
}

test('simple/adders.js', async () => {
  const addersSrcFile = path.join(repoRoot, 'examples/simple/adders.js');

  const result = await groupedLog(addersSrcFile);
  assert.equal(result.size, 1, 'number of files');

  const fileData = result.get(addersSrcFile);
  const fileSrc = await readFile(addersSrcFile, 'utf8');
  assert.equal(fileData.fullPath, addersSrcFile, 'fullPath');
  assert.equal(fileData.ics.size, 34, 'number of ics');
  assert.ok(fileData.deopts.size >= 12, 'number of deopts');
  assert.equal(fileData.codes.size, 16, 'number of codes');
  assert.equal(fileData.src, fileSrc, 'file source');

  const deoptLocation = fileData.deoptLocations[0];
  assert.equal(deoptLocation, 'addAny:93:27', 'first deoptLocation');

  const deoptData = fileData.deopts.get(deoptLocation);
  assert.equal(deoptData.file, addersSrcFile, 'deopt file path');

  const updateData = deoptData.updates[2];
  assert.equal(updateData.bailoutType, 'eager', 'deopt update bailout type');
});

test('two-modules/adders.js', async () => {
  const srcFile = path.join(repoRoot, 'examples/two-modules/objects.js');
  const entryFile = path.join(repoRoot, 'examples/two-modules/adders.js');

  const result = await groupedLog(entryFile);
  assert.equal(result.size, 2, 'number of files');

  const fileData = result.get(srcFile);
  const fileSrc = await readFile(srcFile, 'utf8');
  assert.equal(fileData.fullPath, srcFile, 'fullPath');
  assert.equal(fileData.ics.size, 25, 'number of ics');
  assert.equal(fileData.codes.size, 9, 'number of codes');
  assert.equal(fileData.src, fileSrc, 'file source');

  const icLocation = fileData.icLocations[0];
  assert.equal(icLocation, 'Object1:3:12', 'first icLocation');

  const icData = fileData.ics.get(icLocation);
  assert.equal(icData.file, srcFile, 'ics file path');

  const updateData = icData.updates[0];
  // Map identifiers are heap addresses that vary per run
  assert.match(updateData.map, /^[0-9a-f]+$/, 'ics update map');
});

test('function names and paths containing spaces', async () => {
  // realpath: V8 logs resolved paths, and tmpdir() may be a symlink
  const srcDir = await realpath(
    await mkdtemp(path.join(tmpdir(), 'deopt test ')),
  );
  const srcFile = path.join(srcDir, 'names.js');

  try {
    await writeFile(
      srcFile,
      `const o = {
  x: 1,
  get 'a b'() {
    return this.x;
  },
  'c d'() {
    return this.x;
  },
};
const ev = eval('(function evalFn(p) { return p.x; })');
let s = 0;
for (let i = 0; i < 1e4; i++) s += o['a b'] + o['c d']() + ev(o);
`,
    );

    const result = await groupedLog(srcFile);
    assert.deepEqual([...result.keys()], [srcFile], 'files');

    const fileData = result.get(srcFile);
    const codes = [...fileData.codes.values()];
    const ics = [...fileData.ics.values()];
    for (const info of [...codes, ...ics]) {
      assert.equal(info.file, srcFile, `file of ${info.functionName}`);
    }

    const codeNames = codes.map((x) => x.functionName);
    assert.ok(codeNames.includes('get a b'), 'getter code name');
    assert.ok(codeNames.includes('c d'), 'string-keyed method code name');

    const icNames = ics.map((x) => x.functionName);
    assert.ok(icNames.includes('get a b'), 'getter ic name');
    assert.ok(icNames.includes('c d'), 'string-keyed method ic name');
  } finally {
    await rm(srcDir, { recursive: true, force: true });
  }
});

test('V8 OSR tiers and specialized inline cache states', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'deopt-test-'));
  const log = path.join(dir, 'v8.log');
  const file = path.join(dir, 'loop.js');
  try {
    await writeFile(file, 'function loop(o) { return o.x; }');
    await writeFile(
      log,
      [
        `code-creation,JS,12,1,0x1000,64,loop ${file}:1:14,0x5000,o+`,
        'LoadIC,0x1008,2,1,29,P,H,0x6000,x,,',
        'LoadIC,0x1008,3,1,29,H,N,0x7000,x,,',
        'LoadIC,0x1008,4,1,30,P,D,0x8000,y,,',
        `code-creation,JS,13,5,0x2000,64,loop ${file}:1:14,0x5000,o*`,
        `code-creation,JS,12,6,0x3000,64,loop ${file}:1:14,0x5000,o+'`,
        `code-creation,JS,13,7,0x4000,64,loop ${file}:1:14,0x5000,o*'`,
      ].join('\n') + '\n',
    );

    const data = groupByFileAndLocation(await processLog(log)).get(file);
    const [code] = data.codes.values();
    assert.deepEqual(
      code.updates.map((update) => update.stateName),
      ['maglev', 'optimized', 'maglev', 'optimized'],
    );
    const [x, y] = data.ics.values();
    assert.equal(x.updates[0].newStateName, 'homomorphic');
    assert.equal(x.updates[0].newStateSeverity, 2);
    assert.equal(x.updates[1].oldStateName, 'homomorphic');
    assert.equal(y.updates[0].newStateName, 'megadom');
    assert.equal(y.updates[0].newStateSeverity, 2);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
