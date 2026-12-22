import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
test('pinned local runtime', () => {
  const p = JSON.parse(readFileSync('package.json', 'utf8'));
  const c = JSON.parse(readFileSync('tsconfig.json', 'utf8'));
  assert.equal(p.dependencies['@stellar/stellar-sdk'], '17.4.0');
  assert.equal(p.type, 'module');
  assert.equal(c.compilerOptions.strict, true);
  assert.equal(typeof JSON.parse(readFileSync('package-lock.json', 'utf8')).lockfileVersion, 'number');
});
