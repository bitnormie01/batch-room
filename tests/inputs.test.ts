import assert from 'node:assert/strict';
import test from 'node:test';
import { StrKey } from '@stellar/stellar-sdk';
import { batch, units, amount, identity, MAX } from '../src/inputs.ts';
const receiver = StrKey.encodeEd25519PublicKey(new Uint8Array(32).fill(11));
const issuer = StrKey.encodeEd25519PublicKey(new Uint8Array(32).fill(19));
test('exact identity and decimal endpoints', () => {
  assert.deepEqual(identity({ recipient: receiver, issuer, code: 'Usd' }), {
    recipient: receiver,
    issuer,
    code: 'Usd',
    assetType: 'credit_alphanum4',
  });
  assert.equal(identity({ recipient: receiver, issuer, code: 'Batch1' }).assetType, 'credit_alphanum12');
  for (const v of [
    { recipient: issuer, issuer, code: 'Usd' },
    { recipient: receiver.toLowerCase(), issuer, code: 'Usd' },
    { recipient: 'M' + receiver.slice(1), issuer, code: 'Usd' },
    { recipient: receiver, issuer, code: 'UsΔ' },
  ])
    assert.throws(() => identity(v));
  assert.equal(units('0.0000000'), 0n);
  assert.equal(units('922337203685.4775807'), MAX);
  assert.equal(amount(units('40.0000001')), '40.0000001');
  for (const x of ['', undefined, 0, '+1', '-1', '1e1', '1.00000001', ' 1', '1 ', '922337203685.4775808'])
    assert.throws(() => units(x));
});
test('validate every bounded literal ordered grant', () => {
  assert.deepEqual(batch('grant_id,amount\r\nA,1\r\nB,1\r\n'), [
    { id: 'A', units: 10000000n },
    { id: 'B', units: 10000000n },
  ]);
  for (const x of [
    'A,1',
    'grant_id,amount\nA,1\nA,2',
    'grant_id,amount\nA,0',
    'grant_id,amount\nA,1\nB,',
    'grant_id,amount\n"A",1',
    'grant_id,amount\nA,1,2',
    'grant_id,amount\nA,1\n\n',
    'a'.repeat(16385),
    'grant_id,amount\n' + Array.from({ length: 101 }, (_, i) => 'a' + i + ',1').join('\n'),
  ])
    assert.throws(() => batch(x));
});
