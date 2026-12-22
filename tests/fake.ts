/** A stand-in Horizon that answers from the recorded sample, in Horizon's JSON shape. */
import { readFileSync } from 'node:fs';
import type { Get } from '../src/horizon.ts';
import { formatAmount } from '../src/money.ts';
import type { AccountState } from '../src/preflight.ts';
import { fromJson } from '../src/snapshot.ts';

export const sample = JSON.parse(readFileSync('web/sample.json', 'utf8')) as {
  sender: string;
  csv: string;
  snapshot: string;
};
export const evidence = JSON.parse(readFileSync('evidence/testnet.json', 'utf8'));
export const observed = fromJson(sample.snapshot);

export function horizonAccount(state: AccountState) {
  return {
    sequence: state.sequence,
    subentry_count: state.subentries,
    num_sponsoring: state.sponsoring,
    num_sponsored: state.sponsored,
    data: state.memoRequired ? { 'config.memo_required': 'MQ==' } : {},
    balances: [
      ...[...state.lines].map(([key, line]) => ({
        asset_type: key.split(':')[0].length > 4 ? 'credit_alphanum12' : 'credit_alphanum4',
        asset_code: key.split(':')[0],
        asset_issuer: key.split(':')[1],
        balance: formatAmount(line.balance),
        limit: formatAmount(line.limit),
        buying_liabilities: formatAmount(line.buying),
        selling_liabilities: formatAmount(line.selling),
        is_authorized: line.authorized,
      })),
      {
        asset_type: 'native',
        balance: formatAmount(state.native.balance),
        buying_liabilities: formatAmount(state.native.buying),
        selling_liabilities: formatAmount(state.native.selling),
      },
    ],
  };
}

export const fakeHorizon: Get = async path => {
  if (path === '/') return { status: 200, body: { network_passphrase: 'Test SDF Network ; September 2015' } };
  if (path.startsWith('/ledgers')) {
    const record = { sequence: 123, closed_at: new Date().toISOString(), base_reserve_in_stroops: 5_000_000 };
    return { status: 200, body: { _embedded: { records: [record] } } };
  }
  const state = observed.accounts.get(path.replace('/accounts/', ''));
  return state ? { status: 200, body: horizonAccount(state) } : { status: 404, body: {} };
};
