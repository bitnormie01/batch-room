import assert from 'node:assert/strict';
import test from 'node:test';
import { line, evaluate } from '../src/capacity.ts';
import { batch } from '../src/inputs.ts';
import type { Identity } from '../src/inputs.ts';
const id: Identity = { recipient: 'receiver', issuer: 'issuer', code: 'BR', assetType: 'credit_alphanum4' };
const valid = {
  asset_code: 'BR',
  asset_issuer: 'issuer',
  asset_type: 'credit_alphanum4',
  is_authorized: true,
  balance: '0.0000000',
  buying_liabilities: '0.0000000',
  limit: '100',
};
const account = (balances: unknown) => ({ id: 'receiver', account_id: 'receiver', balances });
const native = { asset_type: 'native', balance: '5' };
const rows = (a: string, b: string) => batch('grant_id,amount\nA,' + a + '\nB,' + b);
test('one exact line; zero is existing but blank is invalid', () => {
  assert.equal(line(account([native]), id, true), null);
  assert.throws(() => line(account([valid]), id, true), /already exists/);
  assert.equal(line(account([native, valid]), id)?.room, 1000000000n);
  assert.throws(() => line(account([{ ...valid, asset_issuer: 'other' }]), id), /absent/);
  assert.throws(() => line(account([{ ...valid, asset_code: 'Br' }]), id), /absent/);
  assert.throws(() => line({ ...account([valid]), id: 'other' }, id), /malformed/);
  assert.throws(() => line(account([{ ...valid, asset_type: 'credit_alphanum12' }]), id), /ambiguous/);
  assert.throws(() => line(account([valid, valid]), id), /ambiguous/);
  assert.throws(
    () => line(account([{ ...valid, is_authorized: false, is_authorized_to_maintain_liabilities: true }]), id),
    /authorized/,
  );
  for (const invalid of ['', undefined])
    assert.throws(() => line(account([{ ...valid, buying_liabilities: invalid }]), id), /invalid amount/);
  assert.throws(() => line(account([{ ...valid, buying_liabilities: '101' }]), id), /inconsistent/);
  assert.throws(() => line(account([{ asset_type: 'credit_alphanum4' }]), id, true), /malformed/);
});
test('ordered, exact and buying room only', () => {
  const v = line(account([valid]), id)!;
  assert.equal(evaluate(rows('60', '50'), v).excess, '10.0000000');
  assert.equal(evaluate(rows('60', '40'), v).status, 'fits');
  assert.equal(evaluate(rows('60', '40.0000001'), v).excess, '0.0000001');
  assert.equal(evaluate(rows('101', '1'), v).rows[1].status, 'not evaluated');
  assert.equal(evaluate(rows('100', '101'), v).firstOver, 'B');
  assert.equal(
    line(account([{ ...valid, balance: '20', buying_liabilities: '15', selling_liabilities: '5' }]), id)?.room,
    650000000n,
  );
  const max = line(account([{ ...valid, limit: '922337203685.4775807' }]), id)!;
  assert.equal(evaluate(rows('922337203685.4775807', '922337203685.4775807'), max).excess, '922337203685.4775807');
});
