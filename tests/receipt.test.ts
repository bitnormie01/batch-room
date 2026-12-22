import assert from 'node:assert/strict';
import test from 'node:test';
import { Account, Asset, Operation, StrKey, TransactionBuilder } from '@stellar/stellar-sdk';
import { identity } from '../src/inputs.ts';
import { ORIGIN, PASSPHRASE } from '../src/horizon.ts';
import { txId, inspect, inspectOperation, creation } from '../src/receipt.ts';
const addr = (x: number) => StrKey.encodeEd25519PublicKey(new Uint8Array(32).fill(x));
const id = identity({ recipient: addr(12), issuer: addr(13), code: 'BR' });
const tx = new TransactionBuilder(new Account(id.recipient, '3'), { fee: '1000', networkPassphrase: PASSPHRASE })
  .addOperation(Operation.changeTrust({ asset: new Asset(id.code, id.issuer), limit: '100', source: id.recipient }))
  .setTimebounds(1797876000, 1797876060)
  .build();
const i = { ...id, hash: txId(tx), fee: '1000', minTime: '1797876000', maxTime: '1797876060', preLedger: 100 };
const h = {
  hash: i.hash,
  successful: true,
  source_account: id.recipient,
  operation_count: 1,
  envelope_xdr: tx.toXdr(),
  ledger: 101,
};
const op = '120192477935251457',
  fx = '0120192477935251457-0000000001';
const credit = { asset_code: id.code, asset_issuer: id.issuer, asset_type: id.assetType, limit: '100' };
const receipt = {
  ...credit,
  id: op,
  type: 'change_trust',
  source_account: id.recipient,
  trustor: id.recipient,
  trustee: id.issuer,
  transaction_hash: i.hash,
  transaction_successful: true,
};
const effect = {
  ...credit,
  id: fx,
  type: 'trustline_created',
  account: id.recipient,
  _links: { operation: { href: ORIGIN + '/operations/' + op } },
};
const page = (...records: unknown[]) => ({ _embedded: { records } });
test('the returned original standalone hash and ordinary decoded envelope are required', () => {
  assert.equal(inspect(h, i), 101);
  for (const o of [
    { ...h, operation_count: 2 },
    { ...h, hash: 'f'.repeat(64) },
    { ...h, inner_transaction: {} },
    { ...h, ledger: 100 },
    { ...h, envelope_xdr: '' },
  ])
    assert.throws(() => inspect(o, i));
  const wrapper = TransactionBuilder.buildFeeBumpTransaction(addr(14), '2000', tx, PASSPHRASE);
  // An inner requested/echoed hash is not a receipt for this wrapped envelope.
  assert.throws(() => inspect({ ...h, envelope_xdr: wrapper.toXdr() }, i), /wrapper/);
  const other = new TransactionBuilder(new Account(id.recipient, '3'), { fee: '1000', networkPassphrase: PASSPHRASE })
    .addOperation(Operation.changeTrust({ source: addr(15), asset: new Asset(id.code, id.issuer), limit: '100' }))
    .setTimebounds(1797876000, 1797876060)
    .build();
  const bad = { ...i, hash: txId(other) };
  assert.throws(() => inspect({ ...h, hash: bad.hash, envelope_xdr: other.toXdr() }, bad));
});
test('effect retains padded long ID, type, canonical scope, account and unsigned limit', () => {
  assert.equal(inspectOperation(page(receipt), i), op);
  assert.equal(creation(page(effect), i, op), fx);
  for (const o of [
    { ...receipt, trustee: addr(18) },
    { ...receipt, transaction_successful: false },
  ])
    assert.throws(() => inspectOperation(page(o), i));
  for (const o of [
    { ...effect, type: 'trustline_updated' },
    { ...effect, id: '0120192477935251458-0000000001' },
    { ...effect, id: '' },
    { ...effect, limit: '99' },
    { ...effect, _links: { operation: { href: 'https://example.invalid/operations/' + op } } },
  ])
    assert.throws(() => creation(page(o), i, op));
  assert.throws(() => creation(page(effect, effect), i, op));
});
