import test from 'node:test';
import assert from 'node:assert/strict';
import { parseFnFile } from '../lib/log-processing/parse-fn-file.js';

const cases = [
  ['addAny /project/adders.js', 'addAny', '/project/adders.js'],
  [' /project/adders.js', '', '/project/adders.js'],
  ['addAny /my project/adders.js', 'addAny', '/my project/adders.js'],
  ['get foo /project/adders.js', 'get foo', '/project/adders.js'],
  ['get foo /my project/adders.js', 'get foo', '/my project/adders.js'],
  ['get foo C:\\my project\\a.js', 'get foo', 'C:\\my project\\a.js'],
  ['get protocol node:internal/url', 'get protocol', 'node:internal/url'],
  ['foo evalmachine.<anonymous>', 'foo', 'evalmachine.<anonymous>'],
  ['foo', 'foo', ''],
];

for (const [fnFile, functionName, file] of cases) {
  test(`parses "${fnFile}"`, () => {
    assert.deepEqual(parseFnFile(fnFile), { functionName, file });
  });
}
