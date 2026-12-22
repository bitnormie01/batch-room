import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createTrustline, loadKeys } from '../scripts/fixture.ts';
import type { Net } from '../scripts/fixture.ts';
import { lineFullAt, partlyUsed } from '../src/evidence.ts';
import { AccountMissing } from '../src/horizon.ts';
import type { Read } from '../src/horizon.ts';
import { identity } from '../src/inputs.ts';

const temp = () => mkdtempSync(join(tmpdir(), 'batch-room-fixture-'));

test('a restart keeps the same throwaway keys', () => {
  const dir = temp();
  try {
    const first = loadKeys(dir);
    assert.equal(loadKeys(dir).recipient.secret(), first.recipient.secret());
    assert.notEqual(first.recipient.publicKey(), first.issuer.publicKey());
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('an unknown submission result is never sent again; the rerun only reads', async () => {
  const dir = temp();
  const keys = loadKeys(dir);
  const id = identity({ recipient: keys.recipient.publicKey(), issuer: keys.issuer.publicKey(), code: 'ROOM' });
  const closed = new Date().toISOString();
  const reads: string[] = [];
  const read: Read = async path => {
    reads.push(path);
    if (path === '/accounts/' + id.issuer)
      return { body: { id: id.issuer, account_id: id.issuer, flags: { auth_required: false } }, ledger: '40' };
    if (path === '/ledgers/40')
      return { body: { sequence: 40, closed_at: closed, base_reserve_in_stroops: 5000000 }, ledger: '40' };
    if (path === '/accounts/' + id.recipient)
      return {
        body: {
          id: id.recipient,
          account_id: id.recipient,
          subentry_count: 0,
          num_sponsoring: 0,
          num_sponsored: 0,
          sequence: '43',
          balances: [{ asset_type: 'native', balance: '10000', selling_liabilities: '0' }],
        },
        ledger: '40',
      };
    throw new AccountMissing(id.recipient);
  };
  let posts = 0;
  const net: Net = {
    connect: async () => read,
    post: async () => {
      posts++;
      throw new Error('gateway timeout');
    },
  };
  try {
    await assert.rejects(createTrustline(dir, id, keys.recipient, net), /gateway timeout/);
    const before = reads.length;
    await assert.rejects(createTrustline(dir, id, keys.recipient, net));
    assert.equal(posts, 1);
    assert.match(reads[before], /^\/transactions\/[0-9a-f]{64}$/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the partly used example is only accepted in its exact shape', () => {
  const recipient = 'G' + 'A'.repeat(55),
    hash = 'b'.repeat(64);
  assert.deepEqual(partlyUsed({ partlyUsed: { recipient, hash, extra: 1 } }), { recipient, hash });
  for (const bad of [null, {}, { partlyUsed: { recipient, hash: 'x' } }, { partlyUsed: { recipient: 'M', hash } }])
    assert.equal(partlyUsed(bad), undefined);
});

test('only a ledger-recorded line-full failure counts as the rejected batch', () => {
  // Real result_xdr values returned by Testnet Horizon.
  const lineFull = 'AAAAAAAAASz/////AAAAAwAAAAAAAAABAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAB////+AAAAAA=';
  const success = 'AAAAAAAAAGQAAAAAAAAAAQAAAAAAAAAGAAAAAAAAAAA=';
  const hash = 'c'.repeat(64);
  assert.equal(lineFullAt({ hash, successful: false, result_xdr: lineFull }, hash), 3);
  assert.equal(lineFullAt({ hash, successful: true, result_xdr: success }, hash), undefined);
  assert.equal(lineFullAt({ hash, successful: false, result_xdr: success }, hash), undefined);
  assert.equal(lineFullAt({ hash, successful: false, result_xdr: lineFull }, 'd'.repeat(64)), undefined);
});
