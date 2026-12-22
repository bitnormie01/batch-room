import { amount, record, units } from './inputs.ts';
import type { Grant, Identity } from './inputs.ts';
export type Line = { limit: bigint; balance: bigint; buying: bigint; room: bigint };
type Row = {
  id: string;
  amount: string;
  status: 'fits' | 'over' | 'not evaluated';
  remaining?: string;
  excess?: string;
};
export type Report = {
  status: 'fits' | 'over';
  limit: string;
  balance: string;
  buying: string;
  room: string;
  firstOver?: string;
  excess?: string;
  rows: Row[];
};
export function line(raw: unknown, id: Identity, absent = false): Line | null {
  const value = record(raw);
  if (
    value.id !== id.recipient ||
    value.account_id !== id.recipient ||
    !Array.isArray(value.balances) ||
    !value.balances.length
  )
    throw new Error('source malformed');
  const matches: Record<string, unknown>[] = [];
  for (const entry of value.balances as unknown[]) {
    const v = record(entry);
    if (['credit_alphanum4', 'credit_alphanum12'].includes(String(v.asset_type))) {
      if (typeof v.asset_code !== 'string' || typeof v.asset_issuer !== 'string') throw new Error('source malformed');
    } else if (v.asset_type !== 'native' && v.asset_type !== 'liquidity_pool_shares')
      throw new Error('source malformed');
    if (v.asset_code === id.code && v.asset_issuer === id.issuer) matches.push(v);
  }
  if (matches.length === 0) {
    if (absent) return null;
    throw new Error('trustline absent');
  }
  const v = matches[0];
  if (matches.length !== 1 || v.asset_type !== id.assetType) throw new Error('source ambiguous');
  if (absent) throw new Error('trustline already exists');
  if (v.is_authorized !== true) throw new Error('trustline not fully authorized');
  const limit = units(v.limit),
    balance = units(v.balance),
    buying = units(v.buying_liabilities);
  if (balance + buying > limit) throw new Error('source inconsistent');
  return { limit, balance, buying, room: limit - balance - buying };
}
export function evaluate(grants: Grant[], value: Line): Report {
  let left = value.room,
    firstOver: string | undefined,
    excess: string | undefined;
  const rows: Row[] = grants.map(g => {
    const base = { id: g.id, amount: amount(g.units) };
    if (firstOver !== undefined) return { ...base, status: 'not evaluated' };
    if (g.units > left) {
      firstOver = g.id;
      excess = amount(g.units - left);
      return { ...base, status: 'over', remaining: amount(left), excess };
    }
    left -= g.units;
    return { ...base, status: 'fits', remaining: amount(left) };
  });
  return {
    status: firstOver === undefined ? 'fits' : 'over',
    limit: amount(value.limit),
    balance: amount(value.balance),
    buying: amount(value.buying),
    room: amount(value.room),
    firstOver,
    excess,
    rows,
  };
}
