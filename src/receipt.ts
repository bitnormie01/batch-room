import { Asset, Transaction, TransactionBuilder } from '@stellar/stellar-sdk';
import { record, units } from './inputs.ts';
import type { Identity } from './inputs.ts';
import { ORIGIN, PASSPHRASE } from './horizon.ts';
export type Intent = Identity & { hash: string; fee: string; minTime: string; maxTime: string; preLedger: number };
export function txId(tx: Transaction): string {
  return Buffer.from(tx.hash()).toString('hex');
}
export function assertEnvelope(tx: Transaction, intent: Intent): void {
  const op = tx.operations[0];
  const window = tx.timeBounds;
  if (
    tx.toEnvelope().type !== 'envelopeTypeTx' ||
    txId(tx) !== intent.hash ||
    tx.source !== intent.recipient ||
    tx.fee !== intent.fee ||
    window?.minTime !== intent.minTime ||
    window.maxTime !== intent.maxTime ||
    tx.memo.type !== 'none' ||
    tx.operations.length !== 1 ||
    !op ||
    op.type !== 'changeTrust' ||
    (op.source ?? tx.source) !== intent.recipient ||
    !(op.line instanceof Asset) ||
    op.line.getCode() !== intent.code ||
    op.line.getIssuer() !== intent.issuer ||
    op.line.getAssetType() !== intent.assetType ||
    units(op.limit) !== units('100')
  )
    throw new Error('not approved standalone envelope');
}
export function inspect(raw: unknown, intent: Intent): number {
  const r = record(raw),
    ledger = r.ledger;
  if (
    r.hash !== intent.hash ||
    r.successful !== true ||
    r.source_account !== intent.recipient ||
    r.operation_count !== 1 ||
    r.fee_bump_transaction != null ||
    r.inner_transaction != null ||
    typeof r.envelope_xdr !== 'string' ||
    !r.envelope_xdr ||
    typeof ledger !== 'number' ||
    !Number.isSafeInteger(ledger) ||
    ledger <= intent.preLedger ||
    ledger > 4294967295
  )
    throw new Error('not approved standalone receipt');
  const built = TransactionBuilder.fromXdr(r.envelope_xdr, PASSPHRASE);
  if (!(built instanceof Transaction)) throw new Error('wrapper receipt');
  assertEnvelope(built, intent);
  return ledger;
}
function same(r: Record<string, unknown>, intent: Intent): boolean {
  return (
    r.asset_type === intent.assetType &&
    r.asset_code === intent.code &&
    r.asset_issuer === intent.issuer &&
    units(r.limit) === units('100')
  );
}
function items(raw: unknown): unknown[] {
  const items = record(record(raw)._embedded).records;
  if (!Array.isArray(items)) throw new Error('records unavailable');
  return items as unknown[];
}
export function inspectOperation(raw: unknown, intent: Intent): string {
  const list = items(raw);
  if (list.length !== 1) throw new Error('wrong operation count');
  const op = record(list[0]);
  if (
    typeof op.id !== 'string' ||
    !/^\d{1,20}$/.test(op.id) ||
    BigInt(op.id) === 0n ||
    op.type !== 'change_trust' ||
    op.transaction_hash !== intent.hash ||
    op.transaction_successful !== true ||
    op.source_account !== intent.recipient ||
    op.trustor !== intent.recipient ||
    op.trustee !== intent.issuer ||
    !same(op, intent)
  )
    throw new Error('wrong operation');
  return op.id;
}
export function creation(raw: unknown, intent: Intent, op: string): string {
  const list = items(raw);
  // A standalone disposable changeTrust creates exactly the intended classic credit line.
  if (list.length !== 1) throw new Error('ambiguous creation effect');
  const item = record(list[0]);
  const href = record(record(item._links).operation).href;
  const effect = typeof item.id === 'string' ? /^(\d{1,20})-([0-9]{1,16})$/.exec(item.id) : null;
  if (
    item.type !== 'trustline_created' ||
    item.account !== intent.recipient ||
    href !== ORIGIN + '/operations/' + op ||
    !effect ||
    BigInt(effect[1]) !== BigInt(op) ||
    BigInt(effect[2]) === 0n ||
    !same(item, intent)
  )
    throw new Error('wrong creation effect');
  return effect[0];
}
