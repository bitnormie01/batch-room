import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from '../scripts/once.ts';
test('unknown response and restart cannot consume a second write, even with another ID', async () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'batch-room-test-')));
  let attempts = 0;
  try {
    await assert.rejects(
      once(root, 'proof', 'a'.repeat(64), async () => {
        attempts++;
        throw new Error('timeout');
      }),
      /timeout/,
    );
    for (const hash of ['a'.repeat(64), 'b'.repeat(64)])
      await assert.rejects(
        once(root, 'proof', hash, async () => {
          attempts++;
        }),
        /EEXIST/,
      );
    assert.equal(attempts, 1);
    assert.equal(JSON.parse(readFileSync(join(root, 'proof.json'), 'utf8')).id, 'a'.repeat(64));
    const r = await Promise.allSettled([
      once(root, 'issuer-faucet', 'a'.repeat(64), async () => {
        attempts++;
      }),
      once(root, 'issuer-faucet', 'b'.repeat(64), async () => {
        attempts++;
      }),
    ]);
    assert.equal(r.filter(x => x.status === 'fulfilled').length, 1);
    assert.equal(attempts, 2);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
