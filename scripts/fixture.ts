/**
 * Rebuilds the whole Testnet fixture under fresh throwaway keys and proves the predictions against it.
 *
 *   npm run setup                 writes .testnet/{keys,sample,evidence}.json
 *   npm run setup -- --publish    also replaces web/sample.json and evidence/testnet.json
 *
 * Two identical account sets are made: "proof" is used up by the real submissions, "sample" stays
 * untouched so the app's sample keeps giving the same report.
 */
import {
  Asset,
  AuthRequiredFlag,
  AuthRevocableFlag,
  Keypair,
  Operation,
  TransactionBuilder,
} from '@stellar/stellar-sdk';
import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { evaluate, check } from '../src/check.ts';
import { transactions } from '../src/export.ts';
import { httpGet, PASSPHRASE } from '../src/horizon.ts';
import { formatAmount } from '../src/money.ts';
import { toJson } from '../src/snapshot.ts';
import { getJson, mustSend, operationCodes, send, submit } from './lib.ts';

const publish = process.argv.includes('--publish');
const get = httpGet();
const keys: Record<string, string> = {};
const fresh = (name: string) => {
  const pair = Keypair.random();
  keys[name] = pair.secret();
  return pair;
};
const save = (path: string, text: string) => writeFileSync(path, text.trimEnd() + '\n');

mkdirSync('.testnet', { recursive: true });
const funder = fresh('funder');
const open = fresh('openIssuer');
const gated = fresh('gatedIssuer');

console.log('Funding one account through Friendbot...');
const faucet = await fetch('https://friendbot.stellar.org/?addr=' + funder.publicKey(), {
  signal: AbortSignal.timeout(60_000),
});
if (!faucet.ok) throw new Error('Friendbot answered ' + faucet.status);

const create = (who: Keypair, startingBalance: string) =>
  Operation.createAccount({ destination: who.publicKey(), startingBalance });
await mustSend(funder, [create(open, '20'), create(gated, '20')]);
await mustSend(gated, [Operation.setOptions({ setFlags: (AuthRequiredFlag | AuthRevocableFlag) as 1 })]);

const USDX = new Asset('USDX', open.publicKey());
const EXTRA = new Asset('EXTRA', open.publicKey());
const GRANT = new Asset('GRANT', gated.publicKey());
const HOLD = new Asset('HOLD', gated.publicKey());

const trust = (who: Keypair, asset: Asset, limit?: string) =>
  Operation.changeTrust({ asset, limit, source: who.publicKey() });
const issue = (who: Keypair, asset: Asset, amount: string) =>
  Operation.payment({ source: asset.getIssuer(), destination: who.publicKey(), asset, amount });
const authorize = (who: Keypair, asset: Asset) =>
  Operation.setTrustLineFlags({
    source: asset.getIssuer(),
    trustor: who.publicKey(),
    asset,
    flags: { authorized: true },
  });

async function accountSet(set: string) {
  const [sender, ok, limit, noTrust, unauth, memo] = ['sender', 'ok', 'limit', 'notrust', 'unauth', 'memo'].map(n =>
    fresh(`${set}.${n}`),
  );
  const [missing, newAccount, tooSmall] = ['missing', 'new', 'toosmall'].map(n => fresh(`${set}.${n}`));
  await mustSend(funder, [create(sender, '60'), ...[ok, limit, noTrust, unauth, memo].map(who => create(who, '5'))]);
  await mustSend(
    funder,
    [
      trust(sender, USDX),
      issue(sender, USDX, '1000'),
      trust(sender, GRANT),
      authorize(sender, GRANT),
      issue(sender, GRANT, '500'),
      trust(sender, HOLD), // never authorized
      // An open sell offer reserves 20 USDX (selling liabilities).
      Operation.manageSellOffer({
        source: sender.publicKey(),
        selling: USDX,
        buying: Asset.native(),
        amount: '20',
        price: '50',
      }),
    ],
    [sender, open, gated],
  );
  await mustSend(
    funder,
    [
      trust(ok, USDX),
      trust(ok, GRANT),
      authorize(ok, GRANT),
      trust(ok, EXTRA),
      trust(ok, HOLD),
      authorize(ok, HOLD),
      trust(limit, USDX, '100'),
      issue(limit, USDX, '30'),
      // An open buy offer reserves 10 USDX of room (buying liabilities).
      Operation.manageBuyOffer({
        source: limit.publicKey(),
        selling: Asset.native(),
        buying: USDX,
        buyAmount: '10',
        price: '0.01',
      }),
      trust(unauth, GRANT),
      trust(memo, USDX),
      Operation.manageData({ source: memo.publicKey(), name: 'config.memo_required', value: '1' }),
    ],
    [ok, limit, unauth, memo, open, gated],
  );

  const rows: [string, Keypair, string, string][] = [
    ['pay-01', ok, '40', 'USDX'],
    ['pay-02', limit, '25', 'USDX'],
    ['pay-03', limit, '25', 'USDX'],
    ['pay-04', limit, '20', 'USDX'],
    ['pay-05', limit, '10', 'USDX'],
    ['pay-06', noTrust, '15', 'USDX'],
    ['pay-07', unauth, '50', 'GRANT'],
    ['pay-08', ok, '100', 'GRANT'],
    ['pay-09', missing, '10', 'USDX'],
    ['pay-10', newAccount, '5', 'XLM'],
    ['pay-11', tooSmall, '0.5', 'XLM'],
    ['pay-12', ok, '5', 'XLM'],
    ['pay-13', ok, '1', 'EXTRA'],
    ['pay-14', ok, '1', 'HOLD'],
    ['pay-15', ok, '890', 'USDX'],
    ['pay-16', ok, '55', 'XLM'],
    ['pay-17', memo, '5', 'USDX'],
  ];
  const assets: Record<string, string> = Object.fromEntries(
    [USDX, EXTRA, GRANT, HOLD].map(a => [a.getCode(), a.getCode() + ':' + a.getIssuer()]),
  );
  const csv = [
    'id,destination,amount,asset',
    ...rows.map(([id, who, amount, code]) => [id, who.publicKey(), amount, assets[code] ?? code].join(',')),
  ].join('\n');
  return { sender, ok, csv, assets };
}

console.log('Building the sample accounts...');
const sample = await accountSet('sample');
console.log('Building the proof accounts...');
const proof = await accountSet('proof');

type Proof = {
  name: string;
  claim: string;
  transaction: string;
  inLedger: boolean;
  expected: { transaction: string; operations: string[] };
};
const proofs: Proof[] = [];

/** Records a submission and stops the run if the network disagrees with the prediction. */
async function record(
  name: string,
  claim: string,
  result: { hash: string; inLedger: boolean; code: string },
  expected: { transaction: string; operations: string[] },
) {
  let actual = { transaction: result.code, operations: [] as string[] };
  if (result.inLedger) {
    const { body } = await getJson('/transactions/' + result.hash);
    actual = operationCodes(String(body.result_xdr));
  }
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`${name}: predicted ${JSON.stringify(expected)}, network said ${JSON.stringify(actual)}`);
  }
  console.log(`  ${name}: as predicted (${result.hash})`);
  proofs.push({ name, claim, transaction: result.hash, inLedger: result.inLedger, expected });
}

const valid = () => Math.floor(Date.now() / 1000) + 600;
async function submitExport(request: Parameters<typeof check>[1], signer: Keypair) {
  const { report, observed } = await check(get, request);
  const chunks = transactions(report.results, observed.sender, observed.accounts.get(observed.sender)!.sequence, {
    feePerOp: request.feePerOp ?? 1000n,
    validUntil: valid(),
  });
  const results = [];
  for (const chunk of chunks) {
    const envelope = TransactionBuilder.fromXDR(chunk.xdr, PASSPHRASE);
    envelope.sign(signer);
    results.push({ chunk, result: await submit(envelope as Parameters<typeof submit>[0]) });
  }
  return { report, results };
}

console.log('Proving the predictions...');
const request = { sender: proof.sender.publicKey(), csv: proof.csv };

// 1. The whole list as one transaction: it must fail, and each operation must answer as predicted.
{
  const { report } = await check(get, { ...request, createMissing: false });
  const predicted = report.results.map(r => (r.status === 'ready' ? 'op_success' : r.code!));
  // The memo rule is a sender convention (SEP-29); the network itself accepts that payment.
  predicted[predicted.length - 1] = 'op_success';
  const operations = report.results.map(({ row }) =>
    Operation.payment({
      destination: row.destination,
      asset: row.asset === 'XLM' ? Asset.native() : new Asset(...(row.asset.split(':') as [string, string])),
      amount: formatAmount(row.amount),
    }),
  );
  await record(
    'whole-list',
    'The unfiltered 17-row list sent as one transaction fails, with the predicted code on every operation.',
    await send(proof.sender, operations),
    { transaction: 'tx_failed', operations: predicted },
  );
}

// 2. The ready rows, exactly as the app exports them, with account creation on.
{
  const { report, results } = await submitExport({ ...request, createMissing: true }, proof.sender);
  await record(
    'safe-part',
    `The exported ${report.ready} ready rows, signed and submitted unchanged, all succeed.`,
    results[0].result,
    { transaction: 'tx_success', operations: Array(report.ready).fill('op_success') },
  );
}

// 3. Below the reserve a new account cannot be created.
await record(
  'low-reserve',
  'create_account with 0.5 XLM fails with op_low_reserve.',
  await send(proof.sender, [create(fresh('lowreserve'), '0.5')]),
  { transaction: 'tx_failed', operations: ['op_low_reserve'] },
);

// 4. More than 100 rows: three transactions, all succeed.
{
  const lines = Array.from({ length: 230 }, (_, i) => `bulk-${i + 1},${proof.ok.publicKey()},0.1,${proof.assets.USDX}`);
  const csv = ['id,destination,amount,asset', ...lines].join('\n');
  const { results } = await submitExport({ sender: proof.sender.publicKey(), csv }, proof.sender);
  for (const [i, { chunk, result }] of results.entries()) {
    await record(
      `bulk-${i + 1}-of-${results.length}`,
      `230-row list, exported transaction ${i + 1}: ${chunk.operations} operations succeed.`,
      result,
      { transaction: 'tx_success', operations: Array(chunk.operations).fill('op_success') },
    );
  }
}

// 5 and 6. The XLM reserve, to the stroop. A sender with 10 XLM and nothing else can spend 9 XLM less the fee.
for (const [name, amount, ready] of [
  ['reserve-over', '8.9999901', false],
  ['reserve-exact', '8.99999', true],
] as const) {
  const edge = fresh(name);
  await mustSend(funder, [create(edge, '10')]);
  const csv = `id,destination,amount,asset\n${name},${proof.ok.publicKey()},${amount},XLM`;
  const { report } = await check(get, { sender: edge.publicKey(), csv, feePerOp: 100n });
  if ((report.ready === 1) !== ready) throw new Error(name + ': unexpected prediction');
  await record(
    name,
    ready
      ? 'Sending exactly balance minus reserve minus a 100-stroop fee succeeds.'
      : 'One stroop more fails with op_underfunded.',
    await send(
      edge,
      [Operation.payment({ destination: proof.ok.publicKey(), asset: Asset.native(), amount })],
      [],
      100,
    ),
    { transaction: ready ? 'tx_success' : 'tx_failed', operations: [ready ? 'op_success' : 'op_underfunded'] },
  );
}

// 7. A sender holding tokens but no spendable XLM cannot even pay the fee.
{
  const poor = fresh('poor');
  await mustSend(funder, [create(poor, '1.5')]);
  await mustSend(funder, [trust(poor, USDX), issue(poor, USDX, '10')], [poor, open]);
  const csv = `id,destination,amount,asset\nfee-1,${proof.ok.publicKey()},1,${proof.assets.USDX}`;
  const { report } = await check(get, { sender: poor.publicKey(), csv });
  if (report.results[0].code !== 'tx_insufficient_balance') throw new Error('poor: unexpected prediction');
  await record(
    'no-fee',
    'Horizon rejects the transaction at submission (tx_insufficient_balance); it never reaches a ledger.',
    await send(poor, [Operation.payment({ destination: proof.ok.publicKey(), asset: USDX, amount: '1' })]),
    { transaction: 'tx_insufficient_balance', operations: [] },
  );
}

// 8. When both ends are wrong, the destination's code is the one the network reports.
{
  const nobody = fresh('nobody');
  await mustSend(funder, [create(nobody, '2')]);
  const csv = `id,destination,amount,asset\nboth-1,${nobody.publicKey()},1,${proof.assets.EXTRA}`;
  const { report } = await check(get, { sender: proof.sender.publicKey(), csv });
  if (report.results[0].code !== 'op_no_trust') throw new Error('precedence: unexpected prediction');
  await record(
    'both-ends-wrong',
    'Neither side holds the asset: the network answers op_no_trust, not op_src_no_trust.',
    await send(proof.sender, [Operation.payment({ destination: nobody.publicKey(), asset: EXTRA, amount: '1' })]),
    { transaction: 'tx_failed', operations: ['op_no_trust'] },
  );
}

const checked = await check(get, { sender: sample.sender.publicKey(), csv: sample.csv });
const expectation = (createMissing: boolean) =>
  evaluate(checked.parsed, checked.observed, { sender: '', csv: '', createMissing }).results.map(
    r => r.code ?? r.operation,
  );
const sampleJson = toJson(checked.observed);
save(
  '.testnet/sample.json',
  JSON.stringify(
    { recordedAt: new Date().toISOString(), sender: checked.observed.sender, csv: sample.csv, snapshot: sampleJson },
    null,
    1,
  ),
);
save(
  '.testnet/evidence.json',
  JSON.stringify(
    {
      network: PASSPHRASE,
      createdAt: new Date().toISOString(),
      sample: {
        sender: checked.observed.sender,
        csv: sample.csv,
        expected: { plain: expectation(false), createMissing: expectation(true) },
      },
      proofs,
    },
    null,
    2,
  ),
);
save('.testnet/keys.json', JSON.stringify(keys, null, 2));
if (publish) {
  mkdirSync('evidence', { recursive: true });
  copyFileSync('.testnet/sample.json', 'web/sample.json');
  copyFileSync('.testnet/evidence.json', 'evidence/testnet.json');
}
console.log('\nDone. ' + (publish ? 'web/sample.json and evidence/testnet.json replaced.' : 'See .testnet/.'));
console.log('Try your fixture: npm run start -- .testnet/sample.json');
console.log('Verify it:        npm run verify -- .testnet/evidence.json');
