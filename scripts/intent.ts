import { Account, Asset, Operation, TransactionBuilder } from '@stellar/stellar-sdk';
import type { Transaction } from '@stellar/stellar-sdk';
import { record, units, MAX } from '../src/inputs.ts';
import type { Identity } from '../src/inputs.ts';
import { observation, PASSPHRASE } from '../src/horizon.ts';
import type { Read, Observation } from '../src/horizon.ts';
import { txId } from '../src/receipt.ts';
import type { Intent } from '../src/receipt.ts';
export const ASSET = 'ROOM';
export const FEE = '1000';
/** The trustline limit that the proof fixture approves, in ROOM. */
export const LIMIT = '100.0000000';
export type Prepared = { intent: Intent; sequence: string; envelope: Transaction };
export function makeIntent(
  id: Identity,
  sequence: string,
  minTime: string,
  maxTime: string,
  preLedger: number,
): Prepared {
  if (
    id.code !== ASSET ||
    id.assetType !== 'credit_alphanum4' ||
    !/^(0|[1-9]\d{0,18})$/.test(sequence) ||
    BigInt(sequence) >= MAX ||
    !/^\d{10}$/.test(minTime) ||
    !/^\d{10}$/.test(maxTime) ||
    Number(maxTime) - Number(minTime) !== 600 ||
    !Number.isSafeInteger(preLedger) ||
    preLedger <= 0 ||
    preLedger > 4294967295
  )
    throw new Error('invalid original intent');
  const envelope = new TransactionBuilder(new Account(id.recipient, sequence), {
    fee: FEE,
    networkPassphrase: PASSPHRASE,
  })
    .setTimebounds(Number(minTime), Number(maxTime))
    .addOperation(Operation.changeTrust({ source: id.recipient, asset: new Asset(id.code, id.issuer), limit: LIMIT }))
    .build();
  return { sequence, envelope, intent: { ...id, hash: txId(envelope), fee: FEE, minTime, maxTime, preLedger } };
}
export type Pre = { sequence: string; view: Observation };
export async function precheck(read: Read, id: Identity, clock = Date.now): Promise<Pre> {
  const issuer = (await read('/accounts/' + id.issuer)).body;
  if (issuer.id !== id.issuer || issuer.account_id !== id.issuer || record(issuer.flags).auth_required !== false)
    throw new Error('issuer not in approved default state');
  const view = await observation(read, id, clock, true);
  const r = view.account;
  if (
    r.subentry_count !== 0 ||
    r.num_sponsoring !== 0 ||
    r.num_sponsored !== 0 ||
    typeof r.sequence !== 'string' ||
    !Array.isArray(r.balances)
  )
    throw new Error('recipient not in approved fresh state');
  const natives = (r.balances as unknown[]).map(record).filter(x => x.asset_type === 'native');
  const l = (await read('/ledgers/' + view.ledger)).body;
  const reserve = l.base_reserve_in_stroops;
  if (
    l.sequence !== view.ledger ||
    typeof reserve !== 'number' ||
    !Number.isSafeInteger(reserve) ||
    reserve <= 0 ||
    clock() > view.expiresAt ||
    natives.length !== 1 ||
    units(natives[0].balance) < 3n * BigInt(reserve) + units(natives[0].selling_liabilities) + BigInt(FEE)
  )
    throw new Error('reserve or freshness unproved');
  return { sequence: r.sequence, view };
}
