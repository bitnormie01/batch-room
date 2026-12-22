import { Keypair, TransactionBuilder } from '@stellar/stellar-sdk';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { check } from '../src/check.ts';
import { parseBatch, records } from '../src/csv.ts';
import type { Row } from '../src/csv.ts';
import { reportCsv, transactions } from '../src/export.ts';
import { accountState, httpGet, PASSPHRASE } from '../src/horizon.ts';
import { formatAmount, MAX, parseAmount } from '../src/money.ts';
import { preflight } from '../src/preflight.ts';
import type { AccountState, Accounts, TrustLine } from '../src/preflight.ts';
import { toJson, fromJson } from '../src/snapshot.ts';
import { evidence, fakeHorizon, observed, sample } from './fake.ts';

const key = () => Keypair.random().publicKey();
const [SENDER, ISSUER, DEST] = [key(), key(), key()];
const USDX = 'USDX:' + ISSUER;
const units = (n: string) => parseAmount(n)!;

function line(balance: string, limit = '1000', extra: Partial<TrustLine> = {}): TrustLine {
  return { balance: units(balance), limit: units(limit), buying: 0n, selling: 0n, authorized: true, ...extra };
}
function state(lines: Record<string, TrustLine> = {}, xlm = '100', extra: Partial<AccountState> = {}): AccountState {
  return {
    sequence: '41',
    subentries: Object.keys(lines).length,
    sponsoring: 0,
    sponsored: 0,
    memoRequired: false,
    native: { balance: units(xlm), buying: 0n, selling: 0n },
    lines: new Map(Object.entries(lines)),
    ...extra,
  };
}
const row = (amount: string, asset = USDX, account = DEST, n = 2): Row => ({
  line: n,
  id: 'r' + n,
  destination: account,
  account,
  amount: units(amount),
  asset,
  memo: '',
});
function run(rows: Row[], accounts: Accounts, createMissing = false, feePerOp = 100n) {
  return preflight(rows, SENDER, accounts, { baseReserve: 5_000_000n, feePerOp, createMissing });
}
const usual = (dest: AccountState | null = state({ [USDX]: line('0') }), sender = state({ [USDX]: line('500') })) =>
  new Map([
    [SENDER, sender],
    [DEST, dest],
  ]);
const codes = (report: ReturnType<typeof preflight>) => report.results.map(r => r.code ?? r.operation);

test('amounts are exact to the stroop', () => {
  assert.equal(parseAmount('.1'), 1_000_000n);
  assert.equal(parseAmount('922337203685.4775807'), MAX);
  for (const bad of ['', '.', '-1', '1e3', '1.00000001', '922337203685.4775808', '1,5']) {
    assert.equal(parseAmount(bad), null, bad);
  }
  assert.equal(formatAmount(10_000_001n), '1.0000001');
  assert.equal(formatAmount(-5_000_000n), '-0.5');
});

test('CSV quoting, CRLF and BOM are read', () => {
  assert.deepEqual(records('a,"b,""c""\nd"\r\n1,2'), [
    ['a', 'b,"c"\nd'],
    ['1', '2'],
  ]);
  assert.throws(() => records('a,"b'), /unclosed/);
  const parsed = parseBatch(`\uFEFFid,destination,amount,asset\r\nx,${DEST},1,${USDX}\r\n`);
  assert.equal(parsed.rows.length, 1);
  assert.equal(parsed.rows[0].problem, undefined);
});

test('an SDP wallet-address file takes the disbursement asset from the default', () => {
  const parsed = parseBatch(`email,id,amount,walletAddress,paymentID\na@example.com,4ba1,.1,${DEST},p1`, USDX);
  assert.equal(parsed.format, 'sdp-wallet-address');
  assert.deepEqual([parsed.rows[0].asset, parsed.rows[0].amount], [USDX, 1_000_000n]);
  assert.throws(() => parseBatch('phone,id,amount,verification\n+1,4ba1,1,1987-12-01', USDX), /phone or email only/);
});

test('unusable files are refused and unusable rows are reported, not dropped', () => {
  assert.throws(() => parseBatch(''), /empty/);
  assert.throws(() => parseBatch('id,amount\na,1'), /destination/);
  assert.throws(() => parseBatch('id,destination,amount,amount\n'), /more than once/);
  assert.throws(() => parseBatch('id,destination,amount\n' + 'a,b,1\n'.repeat(1001)), /limit is 1000/);
  const parsed = parseBatch(
    `id,destination,amount,asset\na,nope,1,XLM\nb,${DEST},0,XLM\nc,${DEST},1,BAD\nd,${DEST},1\ne,${DEST},1,`,
  );
  const report = run(parsed.rows, usual());
  assert.deepEqual(codes(report), Array(5).fill('invalid_row'));
});

test('room is cumulative and counts buying liabilities; a blocked row uses nothing', () => {
  const dest = state({ [USDX]: line('30', '100', { buying: units('10') }) });
  const report = run([row('25'), row('25'), row('20'), row('10')], usual(dest));
  assert.deepEqual(codes(report), ['payment', 'payment', 'op_line_full', 'payment']);
  assert.match(report.results[2].reason!, /Only 10 USDX/);
});

test('destination failures', () => {
  assert.deepEqual(codes(run([row('1')], usual(state()))), ['op_no_trust']);
  assert.deepEqual(codes(run([row('1')], usual(state({ [USDX]: line('0', '9', { authorized: false }) })))), [
    'op_not_authorized',
  ]);
  assert.deepEqual(codes(run([row('1')], usual(null))), ['op_no_destination']);
  assert.deepEqual(codes(run([row('1', 'XLM')], usual(null))), ['op_no_destination']);
  assert.deepEqual(codes(run([row('0.5', 'XLM')], usual(null), true)), ['op_low_reserve']);
  // Paying the issuer needs no trustline.
  const accounts = usual().set(ISSUER, state());
  assert.deepEqual(codes(run([row('1', USDX, ISSUER)], accounts)), ['payment']);
});

test('create_account is used once, then the account exists without trustlines', () => {
  const report = run([row('1', 'XLM'), row('0.1', 'XLM', DEST, 3), row('1', USDX, DEST, 4)], usual(null), true);
  assert.deepEqual(codes(report), ['create_account', 'payment', 'op_no_trust']);
});

test('sender failures: trustline, authorization, cumulative balance and selling liabilities', () => {
  const dest = state({ [USDX]: line('0') });
  assert.deepEqual(codes(run([row('1')], usual(dest, state()))), ['op_src_no_trust']);
  assert.deepEqual(codes(run([row('1')], usual(dest, state({ [USDX]: line('9', '10', { authorized: false }) })))), [
    'op_src_not_authorized',
  ]);
  const holding = state({ [USDX]: line('100', '1000', { selling: units('20') }) });
  assert.deepEqual(codes(run([row('50'), row('31'), row('30')], usual(dest, holding))), [
    'payment',
    'op_underfunded',
    'payment',
  ]);
});

test('the XLM reserve, sponsorship, selling liabilities and fees bound what can be sent', () => {
  // (2 + 3 subentries + 1 sponsoring - 2 sponsored) * 0.5 = 2 XLM locked, 1 more in an offer.
  const sender = state({}, '10', { subentries: 3, sponsoring: 1, sponsored: 2 });
  sender.native.selling = units('1');
  const report = run([row('6.99999', 'XLM')], usual(state(), sender));
  assert.deepEqual([report.xlm.minimum, report.xlm.spendable], [units('2'), units('7')]);
  assert.equal(report.ready, 1);
  assert.deepEqual(codes(run([row('6.9999901', 'XLM')], usual(state(), sender))), ['op_underfunded']);
  const broke = state({ [USDX]: line('5') }, '1.5');
  assert.deepEqual(codes(run([row('1')], usual(undefined, broke))), ['tx_insufficient_balance']);
});

test('the issuer sending its own asset is not limited by a balance', () => {
  const report = preflight([row('400')], ISSUER, new Map(usual()).set(ISSUER, state()), {
    baseReserve: 5_000_000n,
    feePerOp: 100n,
    createMissing: false,
  });
  assert.equal(report.ready, 1);
  assert.equal(report.totals[0].available, null);
});

test('memos, SEP-29, self payments and repeats', () => {
  const memoDest = state({ [USDX]: line('0') }, '5', { memoRequired: true });
  assert.deepEqual(codes(run([row('1')], usual(memoDest))), ['memo_required']);
  assert.deepEqual(codes(run([{ ...row('1'), memo: '7' }], usual())), ['memo_needs_own_transaction']);
  assert.deepEqual(codes(run([row('1', USDX, SENDER)], usual())), ['self_payment']);
  assert.equal(run([row('1'), { ...row('1'), line: 3 }], usual()).warnings.length, 1);
});

test('the recorded Testnet sample gives the verdicts the network confirmed', async () => {
  for (const createMissing of [false, true]) {
    const { report } = await check(fakeHorizon, { sender: sample.sender, csv: sample.csv, createMissing });
    assert.deepEqual(codes(report), evidence.sample.expected[createMissing ? 'createMissing' : 'plain']);
  }
});

test('ready rows export as unsigned transactions of at most 100 operations in sequence order', () => {
  const rows = Array.from({ length: 230 }, (_, i) => row('1', USDX, DEST, i + 2));
  const report = run([...rows, row('9999', USDX, DEST, 232)], usual(undefined, state({ [USDX]: line('500') })));
  const chunks = transactions(report.results, SENDER, '41', { feePerOp: 100n, validUntil: 2_000_000_000 });
  assert.deepEqual(
    chunks.map(c => [c.operations, c.sequence]),
    [
      [100, '42'],
      [100, '43'],
      [30, '44'],
    ],
  );
  const decoded = TransactionBuilder.fromXDR(chunks[2].xdr, PASSPHRASE);
  assert.ok('operations' in decoded);
  assert.equal(decoded.signatures.length, 0);
  assert.equal(decoded.fee, '3000');
  assert.equal(chunks[2].lines.at(-1), 231);
});

test('the report CSV quotes fields and defuses spreadsheet formulas', () => {
  const report = run([{ ...row('1'), id: '=HYPERLINK("x"),1' }], usual());
  assert.match(reportCsv(report), /"'=HYPERLINK\(""x""\),1"/);
});

test('snapshots round trip and Horizon replies are validated', () => {
  assert.deepEqual(fromJson(toJson(observed)), observed);
  assert.throws(() => accountState({ sequence: '1', balances: [] }), /Unexpected/);
});

test('the HTTP reader retries rate limits and treats 404 as absent', async () => {
  let calls = 0;
  const get = httpGet((async () => {
    calls++;
    return new Response('{}', { status: calls === 1 ? 429 : 404 });
  }) as typeof fetch);
  assert.equal((await get('/accounts/x')).status, 404);
  assert.equal(calls, 2);
  const failing = httpGet((async () => new Response('', { status: 500 })) as typeof fetch);
  await assert.rejects(failing('/'), /500/);
});
