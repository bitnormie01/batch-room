/**
 * Re-checks the recorded Testnet evidence against public Horizon. No keys, no writes.
 * Usage: npm run verify [-- path/to/evidence.json]
 */
import { Transaction, TransactionBuilder } from '@stellar/stellar-sdk';
import { readFileSync } from 'node:fs';
import { evaluate } from '../src/capacity.ts';
import { lineFullAt, partlyUsed, saved, verify } from '../src/evidence.ts';
import { endpoint, observation, ORIGIN, PASSPHRASE } from '../src/horizon.ts';
import { batch, identity, record } from '../src/inputs.ts';
import type { Identity } from '../src/inputs.ts';

const path = process.argv[2] ?? new URL('../evidence/testnet.json', import.meta.url);
const connect = () => endpoint(fetch, 30_000);
const ok = (line: string) => console.log('  ok  ' + line);

async function report(id: Identity, grants: string) {
  const seen = await observation(await connect(), id);
  if (!seen.value) throw new Error('trustline absent');
  const result = evaluate(batch(grants), seen.value);
  console.log(
    '      ledger ' +
      seen.ledger +
      ': limit ' +
      result.limit +
      ', balance ' +
      result.balance +
      ', buying ' +
      result.buying +
      ', room ' +
      result.room,
  );
  for (const row of result.rows) {
    console.log('      ' + row.id + '  ' + row.amount + '  ' + row.status + (row.excess ? ' by ' + row.excess : ''));
  }
}

async function main() {
  const raw = record(JSON.parse(readFileSync(path, 'utf8')));
  const recorded = saved(raw);
  const sent = record(raw.intent);
  const intent = {
    ...identity(raw),
    hash: recorded.hash,
    fee: String(sent.fee),
    minTime: String(sent.minTime),
    maxTime: String(sent.maxTime),
    preLedger: Number(sent.preLedger),
  };

  console.log('1. Original trustline creation (historical)');
  const { history, status } = await verify(await connect(), intent);
  if (history.op !== recorded.op || history.effect !== recorded.effect || history.txLedger !== recorded.txLedger) {
    throw new Error('Horizon does not match the recorded evidence');
  }
  ok('transaction ' + ORIGIN + '/transactions/' + history.hash);
  ok('one changeTrust ROOM limit 100, operation ' + history.op + ', ledger ' + history.txLedger);
  ok('created a trustline (effect ' + history.effect + ')');
  ok(status === 'captured-room' ? 'the line still has 100 ROOM of room' : 'the line has changed since it was recorded');

  console.log('\n2. Live check on that empty line: grants of 60 then 50');
  await report(intent, 'grant_id,amount\nGrant-01,60\nGrant-02,50');

  const second = partlyUsed(raw);
  if (second) {
    console.log('\n3. Live check on the partly used line: grants of 25, 25, 20');
    const tx = (await (await connect())('/transactions/' + second.hash)).body;
    if (tx.hash !== second.hash || tx.successful !== true) throw new Error('partly used line transaction unproved');
    ok('set up by ' + ORIGIN + '/transactions/' + second.hash);
    await report(
      identity({ ...intent, recipient: second.recipient }),
      'grant_id,amount\nGrant-01,25\nGrant-02,25\nGrant-03,20',
    );
    if (second.rejected) {
      console.log('\n4. The same three grants, actually sent: Stellar rejected them');
      const sent = (await (await connect())('/transactions/' + second.rejected)).body;
      const failed = lineFullAt(sent, second.rejected);
      if (failed !== 3) throw new Error('expected the third payment to fail with a full trustline');
      const envelope = TransactionBuilder.fromXdr(String(sent.envelope_xdr), PASSPHRASE);
      const amounts =
        envelope instanceof Transaction &&
        envelope.operations.map(op =>
          op.type === 'payment' && op.destination === second.recipient && op.asset.getIssuer() === intent.issuer
            ? op.amount
            : 'unexpected',
        );
      if (String(amounts) !== '25.0000000,25.0000000,20.0000000') throw new Error('rejected batch is not 25, 25, 20');
      ok('one transaction paying 25, 25 and 20 ROOM to that line');
      ok('failed on-chain, payment ' + failed + ' of 3: line full');
      ok(ORIGIN + '/transactions/' + second.rejected);
    }
  }
}

main().catch((e: unknown) => {
  console.error('FAILED: ' + (e instanceof Error ? e.message : String(e)));
  process.exitCode = 1;
});
