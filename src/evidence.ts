import { xdr } from '@stellar/stellar-sdk';
import { amount, identity, record, units } from './inputs.ts';
import type { Identity } from './inputs.ts';
import { observation } from './horizon.ts';
import type { Read } from './horizon.ts';
import { creation, inspect, inspectOperation } from './receipt.ts';
import type { Intent } from './receipt.ts';
export type History = Identity & { hash: string; op: string; effect: string; txLedger: number };
export type Evidence = History & {
  ledger: number;
  closedAt: string;
  observedAt: string;
  limit: string;
  balance: string;
  buying: string;
  room: string;
};
export type ProofResult =
  { status: 'historical-only'; history: History } | { status: 'captured-room'; history: History; capture: Evidence };
function seq(v: unknown): number {
  if (typeof v !== 'number' || !Number.isSafeInteger(v) || v <= 0 || v > 4294967295)
    throw new Error('invalid sequence');
  return v;
}
function stamp(v: unknown): string {
  if (typeof v !== 'string' || !Number.isFinite(Date.parse(v)) || new Date(v).toISOString() !== v)
    throw new Error('invalid stamp');
  return v;
}
export function history(raw: unknown): History {
  const r = record(raw);
  const id = identity(r);
  const { hash, op, effect } = r;
  if (
    id.assetType !== r.assetType ||
    typeof hash !== 'string' ||
    !/^[0-9a-f]{64}$/.test(hash) ||
    typeof op !== 'string' ||
    !/^\d{1,20}$/.test(op) ||
    BigInt(op) === 0n ||
    typeof effect !== 'string'
  )
    throw new Error('invalid proof IDs');
  const m = /^(\d{1,20})-([0-9]{1,16})$/.exec(effect);
  if (!m || BigInt(m[1]) !== BigInt(op) || BigInt(m[2]) === 0n) throw new Error('invalid effect ID');
  return { ...id, hash, op, effect, txLedger: seq(r.txLedger) };
}
export function saved(raw: unknown): Evidence {
  const r = record(raw),
    origin = history(r),
    { txLedger } = origin,
    ledger = seq(r.ledger);
  const closedAt = stamp(r.closedAt),
    observedAt = stamp(r.observedAt),
    age = Date.parse(observedAt) - Date.parse(closedAt);
  if (
    ledger < txLedger ||
    age < -15000 ||
    age > 90000 ||
    units(r.limit) !== units('100') ||
    units(r.balance) !== 0n ||
    units(r.buying) !== 0n ||
    units(r.room) !== units('100')
  )
    throw new Error('recorded authorized 100-unit room not proven');
  return {
    ...origin,
    ledger,
    closedAt,
    observedAt,
    limit: '100.0000000',
    balance: '0.0000000',
    buying: '0.0000000',
    room: '100.0000000',
  };
}
const HASH = /^[0-9a-f]{64}$/;

/** The optional second example: a line that already has a balance and a buying liability. */
export type PartlyUsed = { recipient: string; hash: string; rejected?: string };

export function partlyUsed(raw: unknown): PartlyUsed | undefined {
  if (typeof raw !== 'object' || raw === null) return;
  const second = (raw as Record<string, unknown>).partlyUsed;
  if (typeof second !== 'object' || second === null) return;
  const { recipient, hash, rejected } = second as Record<string, unknown>;
  if (
    typeof recipient !== 'string' ||
    !/^G[A-Z2-7]{55}$/.test(recipient) ||
    typeof hash !== 'string' ||
    !HASH.test(hash)
  )
    return;
  return typeof rejected === 'string' && HASH.test(rejected) ? { recipient, hash, rejected } : { recipient, hash };
}

/**
 * For a Horizon transaction record that the ledger rejected: the 1-based number of the payment that
 * failed because the trustline was full. Undefined for any other outcome.
 */
export function lineFullAt(raw: unknown, hash: string): number | undefined {
  const tx = record(raw);
  if (tx.hash !== hash || tx.successful !== false || typeof tx.result_xdr !== 'string') return;
  const { result } = xdr.TransactionResult.fromXdr(tx.result_xdr, 'base64');
  if (result.type !== 'txFailed') return;
  const index = result.results.findIndex(
    op => op.type === 'opInner' && op.tr.type === 'payment' && op.tr.paymentResult.type === 'paymentLineFull',
  );
  return index < 0 ? undefined : index + 1;
}

export async function verify(
  read: Read,
  intent: Intent,
  clock = Date.now,
  retainHistory: (facts: History) => void = () => {},
): Promise<ProofResult> {
  if (!/^[0-9a-f]{64}$/.test(intent.hash)) throw new Error('invalid public intent');
  const base = '/transactions/' + intent.hash;
  const txLedger = inspect((await read(base)).body, intent);
  const op = inspectOperation((await read(base + '/operations')).body, intent);
  const effect = creation((await read('/operations/' + op + '/effects')).body, intent, op);
  const origin = history({ ...intent, op, effect, txLedger });
  retainHistory(origin);
  try {
    const next = await observation(read, intent, clock);
    if (!next.value || clock() > next.expiresAt) throw new Error('no current after-state');
    const capture = saved({
      ...origin,
      ledger: next.ledger,
      closedAt: next.closedAt,
      observedAt: next.observedAt,
      limit: amount(next.value.limit),
      balance: amount(next.value.balance),
      buying: amount(next.value.buying),
      room: amount(next.value.room),
    });
    return { status: 'captured-room', history: origin, capture };
  } catch {
    return { status: 'historical-only', history: origin };
  }
}
