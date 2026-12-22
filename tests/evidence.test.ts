import assert from 'node:assert/strict';
import test from 'node:test';
import { Account, Asset, Operation, StrKey, TransactionBuilder } from '@stellar/stellar-sdk';
import { identity } from '../src/inputs.ts';
import { ORIGIN, PASSPHRASE } from '../src/horizon.ts';
import type { Read } from '../src/horizon.ts';
import { txId } from '../src/receipt.ts';
import { history, saved, verify } from '../src/evidence.ts';
const addr = (n: number) => StrKey.encodeEd25519PublicKey(new Uint8Array(32).fill(n));
const id = identity({ recipient: addr(10), issuer: addr(11), code: 'ROOM' });
const tx = new TransactionBuilder(new Account(id.recipient, '8'), { networkPassphrase: PASSPHRASE, fee: '1000' })
  .setTimebounds(1797876000, 1797876060)
  .addOperation(Operation.changeTrust({ asset: new Asset(id.code, id.issuer), limit: '100' }))
  .build();
const i = { ...id, hash: txId(tx), fee: '1000', minTime: '1797876000', maxTime: '1797876060', preLedger: 9 };
const t = '2026-12-21T18:01:00.000Z',
  op = '120192477935251457',
  effect = '0120192477935251457-0000000001';
const amounts = { asset_type: id.assetType, asset_code: id.code, asset_issuer: id.issuer, limit: '100' };
const page = (v: Record<string, unknown>) => ({ _embedded: { records: [v] } });
function read(buying = '0', good = true, ledger = 10, effectType = 'trustline_created'): Read {
  return async path => {
    let body: Record<string, unknown>;
    if (path === '/transactions/' + i.hash)
      body = {
        hash: i.hash,
        successful: true,
        source_account: id.recipient,
        operation_count: 1,
        envelope_xdr: tx.toXdr(),
        ledger: 10,
      };
    else if (path === '/transactions/' + i.hash + '/operations')
      body = page({
        ...amounts,
        id: op,
        type: 'change_trust',
        transaction_hash: i.hash,
        source_account: id.recipient,
        trustor: id.recipient,
        trustee: id.issuer,
        transaction_successful: true,
      });
    else if (path === '/operations/' + op + '/effects')
      body = page({
        ...amounts,
        id: effect,
        type: effectType,
        account: id.recipient,
        _links: { operation: { href: ORIGIN + '/operations/' + op } },
      });
    else if (path === '/accounts/' + id.recipient)
      body = {
        id: id.recipient,
        account_id: id.recipient,
        balances: [{ ...amounts, balance: '0.0000000', buying_liabilities: buying, is_authorized: good }],
      };
    else if (path === '/ledgers/' + ledger) body = { sequence: ledger, closed_at: t };
    else throw new Error('bad query');
    return { body, ledger: String(ledger) };
  };
}
test('only sanitized original IDs and observed 100 available room', async () => {
  const result = await verify(read(), i, () => Date.parse(t));
  assert.equal(result.status, 'captured-room');
  if (result.status !== 'captured-room') throw new Error('expected capture');
  const actual = result.capture;
  assert.equal(actual.room, '100.0000000');
  assert.equal(actual.effect, effect);
  assert.ok(!('envelope_xdr' in actual));
  assert.throws(() => saved({ ...actual, effect: '0120192477935251458-0000000001' }));
});
test('valid origin survives stale, missing, unauthorized or changed after-state; invalid origin retains nothing', async () => {
  for (const [reader, clock] of [
    [read('1'), () => Date.parse(t)],
    [read(''), () => Date.parse(t)],
    [read('0', false), () => Date.parse(t)],
    [read('0', true, 9), () => Date.parse(t)],
    [read(), () => Date.parse(t) + 90001],
    [
      async (path: string) => {
        if (path.startsWith('/accounts/')) throw new Error('unavailable');
        return read()(path);
      },
      () => Date.parse(t),
    ],
  ] as const) {
    let retained: unknown;
    const result = await verify(
      async p => {
        if (p.startsWith('/accounts/')) assert.deepEqual(retained, history({ ...i, op, effect, txLedger: 10 }));
        return reader(p);
      },
      i,
      clock,
      v => {
        retained = v;
      },
    );
    assert.deepEqual(result, { status: 'historical-only', history: history({ ...i, op, effect, txLedger: 10 }) });
    assert.deepEqual(retained, result.history);
    assert.ok(!('capture' in result));
  }
  let wrote = 0;
  await assert.rejects(
    verify(
      read('0', true, 10, 'trustline_updated'),
      i,
      () => Date.parse(t),
      () => {
        wrote++;
      },
    ),
  );
  assert.equal(wrote, 0);
});
