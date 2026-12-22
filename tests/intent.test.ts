import test from 'node:test';
import assert from 'node:assert/strict';
import { StrKey } from '@stellar/stellar-sdk';
import { identity } from '../src/inputs.ts';
import { assertEnvelope } from '../src/receipt.ts';
import { makeIntent, precheck } from '../scripts/intent.ts';
import type { Read } from '../src/horizon.ts';
const addr = (x: number) => StrKey.encodeEd25519PublicKey(new Uint8Array(32).fill(x));
const id = identity({ recipient: addr(10), issuer: addr(7), code: 'ROOM' });
test('the unsigned intent is deterministic and limited to a 10 minute window', () => {
  const a = makeIntent(id, '42', '1797876000', '1797876600', 23);
  const b = makeIntent(id, '42', '1797876000', '1797876600', 23);
  assert.equal(a.intent.hash, b.intent.hash);
  assert.equal(a.envelope.signatures.length, 0);
  assertEnvelope(a.envelope, a.intent);
  assert.throws(() => makeIntent(id, '42', '1797876000', '1797876601', 23));
});
test('precheck never takes existing zero line, 404 or absent native reserve as proof', async () => {
  const t = Date.parse('2026-12-21T18:00:00.000Z');
  const mock =
    (balance: string, exists = false): Read =>
    async path => {
      if (path === '/accounts/' + id.issuer)
        return { body: { id: id.issuer, account_id: id.issuer, flags: { auth_required: false } }, ledger: '40' };
      if (path === '/ledgers/40')
        return {
          body: { sequence: 40, closed_at: new Date(t).toISOString(), base_reserve_in_stroops: 5000000 },
          ledger: '40',
        };
      if (path === '/accounts/' + id.recipient)
        return {
          body: {
            id: id.recipient,
            account_id: id.recipient,
            subentry_count: 0,
            num_sponsoring: 0,
            num_sponsored: 0,
            sequence: '43',
            balances: [
              { asset_type: 'native', balance, selling_liabilities: '0' },
              ...(exists
                ? [{ asset_type: id.assetType, asset_code: id.code, asset_issuer: id.issuer, balance: '0' }]
                : []),
            ],
          },
          ledger: '40',
        };
      throw new Error('404');
    };
  assert.equal((await precheck(mock('5'), id, () => t)).sequence, '43');
  for (const q of [
    mock('1'),
    mock('5', true),
    async () => {
      throw new Error('account not found');
    },
  ])
    await assert.rejects(precheck(q, id, () => t));
});
