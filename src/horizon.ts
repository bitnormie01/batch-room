/** A small read-only Horizon Testnet client that works in the browser and in Node. */
import type { Row } from './csv.ts';
import { parseAmount } from './money.ts';
import type { AccountState, Accounts, TrustLine } from './preflight.ts';

export const HORIZON = 'https://horizon-testnet.stellar.org';
export const PASSPHRASE = 'Test SDF Network ; September 2015';

export type Get = (path: string) => Promise<{ status: number; body: unknown }>;
export type Observation = {
  sender: string;
  ledger: number;
  closedAt: string;
  baseReserve: bigint;
  accounts: Accounts;
};

export const httpGet =
  (fetcher: typeof fetch = (...args) => fetch(...args)): Get =>
  async path => {
    for (let attempt = 1; ; attempt++) {
      let response: Response;
      try {
        response = await fetcher(HORIZON + path, { cache: 'no-store', signal: AbortSignal.timeout(20_000) });
      } catch {
        throw new Error('Cannot reach Horizon Testnet. Check the connection and try again.');
      }
      if (response.status === 429 && attempt < 4) {
        await new Promise(done => setTimeout(done, 1500 * attempt));
        continue;
      }
      if (response.status === 429) throw new Error('Horizon rate limit reached. Wait a few minutes and try again.');
      if (response.status !== 200 && response.status !== 404) {
        throw new Error('Horizon answered ' + response.status + '.');
      }
      return { status: response.status, body: await response.json() };
    }
  };

type Json = Record<string, unknown>;

function object(value: unknown): Json {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new Error('Unexpected Horizon reply.');
  return value as Json;
}
function stroops(value: unknown): bigint {
  const n = typeof value === 'string' ? parseAmount(value) : null;
  if (n === null) throw new Error('Unexpected amount in a Horizon reply.');
  return n;
}
function count(value: unknown): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) throw new Error('Unexpected Horizon reply.');
  return value;
}

export function accountState(raw: unknown): AccountState {
  const account = object(raw);
  if (!Array.isArray(account.balances) || typeof account.sequence !== 'string') {
    throw new Error('Unexpected Horizon reply.');
  }
  const lines = new Map<string, TrustLine>();
  let native: AccountState['native'] | undefined;
  for (const entry of account.balances.map(object)) {
    if (entry.asset_type === 'native') {
      native = {
        balance: stroops(entry.balance),
        buying: stroops(entry.buying_liabilities),
        selling: stroops(entry.selling_liabilities),
      };
    } else if (entry.asset_type === 'credit_alphanum4' || entry.asset_type === 'credit_alphanum12') {
      lines.set(`${String(entry.asset_code)}:${String(entry.asset_issuer)}`, {
        balance: stroops(entry.balance),
        limit: stroops(entry.limit),
        buying: stroops(entry.buying_liabilities),
        selling: stroops(entry.selling_liabilities),
        authorized: entry.is_authorized === true,
      });
    }
  }
  if (!native) throw new Error('Unexpected Horizon reply.');
  const data = object(account.data ?? {});
  return {
    sequence: account.sequence,
    subentries: count(account.subentry_count),
    sponsoring: count(account.num_sponsoring),
    sponsored: count(account.num_sponsored),
    // SEP-29: the data entry "config.memo_required" holds "1" (base64 "MQ==").
    memoRequired: data['config.memo_required'] === 'MQ==',
    native,
    lines,
  };
}

/** Reads the sender, every destination and the current reserve. */
export async function observe(
  get: Get,
  sender: string,
  rows: Row[],
  progress: (done: number, total: number) => void = () => {},
): Promise<Observation> {
  const root = object((await get('/')).body);
  if (root.network_passphrase !== PASSPHRASE) throw new Error('That server is not Stellar Testnet.');
  const latest = object((await get('/ledgers?order=desc&limit=1')).body);
  const records = object(latest._embedded).records;
  if (!Array.isArray(records) || !records.length) throw new Error('Unexpected Horizon reply.');
  const ledger = object(records[0]);

  const wanted = [...new Set([sender, ...rows.filter(r => !r.problem).map(r => r.account)])];
  const accounts: Accounts = new Map();
  let next = 0;
  const worker = async () => {
    while (next < wanted.length) {
      const id = wanted[next++];
      const reply = await get('/accounts/' + id);
      accounts.set(id, reply.status === 404 ? null : accountState(reply.body));
      progress(accounts.size, wanted.length);
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));

  return {
    sender,
    ledger: count(ledger.sequence),
    closedAt: String(ledger.closed_at),
    baseReserve: BigInt(count(ledger.base_reserve_in_stroops)),
    accounts,
  };
}
