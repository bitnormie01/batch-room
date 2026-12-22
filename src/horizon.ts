import { record } from './inputs.ts';
import type { Identity } from './inputs.ts';
import { line } from './capacity.ts';
import type { Line } from './capacity.ts';
export const ORIGIN = 'https://horizon-testnet.stellar.org';
export const PASSPHRASE = 'Test SDF Network ; September 2015';
export type Read = (path: string) => Promise<{ body: Record<string, unknown>; ledger: string | null }>;
export type Observation = {
  ledger: number;
  closedAt: string;
  observedAt: string;
  expiresAt: number;
  value: Line | null;
  account: Record<string, unknown>;
};
export class AccountMissing extends Error {
  readonly account: string;
  constructor(account: string) {
    super('account not found');
    this.account = account;
  }
}
/** A read-only Testnet Horizon client. One deadline covers every read made through it. */
export async function endpoint(fetcher: typeof fetch = fetch, deadlineMs = 6000): Promise<Read> {
  const signal = AbortSignal.timeout(deadlineMs);
  const read: Read = async path => {
    if (!/^\/(?:[A-Za-z0-9/_-]+)?$/.test(path) || path.startsWith('//')) throw new Error('invalid provider path');
    let res: Response;
    try {
      res = await fetcher(ORIGIN + path, { method: 'GET', cache: 'no-store', redirect: 'error', signal });
    } catch {
      throw new Error('source unavailable');
    }
    const missing = /^\/accounts\/(G[A-Z2-7]{55})$/.exec(path);
    const accountProblem =
      res.status === 404 &&
      missing &&
      /^application\/problem\+json(?:\s*;|$)/i.test(res.headers.get('content-type') ?? '');
    if ((res.url && res.url !== ORIGIN + path) || res.redirected || (!res.ok && !accountProblem))
      throw new Error('source unavailable');
    try {
      if (
        (!accountProblem && !/^application\/(?:hal\+)?json(?:\s*;|$)/i.test(res.headers.get('content-type') ?? '')) ||
        !res.body
      )
        throw new Error();
      const reader = res.body.getReader();
      const chunks: Uint8Array[] = [];
      let size = 0;
      for (;;) {
        const q = await reader.read();
        if (q.done) break;
        size += q.value.byteLength;
        if (size > 1048576) {
          await reader.cancel();
          throw new Error();
        }
        chunks.push(q.value);
      }
      const body = record(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks))));
      if (accountProblem) {
        if (
          body.type !== 'https://stellar.org/horizon-errors/not_found' ||
          body.title !== 'Resource Missing' ||
          body.status !== 404 ||
          typeof body.detail !== 'string' ||
          !body.detail.startsWith('The resource at the url requested was not found.')
        )
          throw new Error();
        throw new AccountMissing(missing[1]);
      }
      return { body, ledger: res.headers.get('Latest-Ledger') };
    } catch (e) {
      if (e instanceof AccountMissing) throw e;
      throw new Error(signal.aborted || accountProblem ? 'source unavailable' : 'source malformed');
    }
  };
  if ((await read('/')).body.network_passphrase !== PASSPHRASE) throw new Error('wrong Testnet passphrase');
  return read;
}
function time(value: unknown): number {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(value))
    throw new Error('source malformed');
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed) || new Date(parsed).toISOString().slice(0, 19) !== value.slice(0, 19))
    throw new Error('source malformed');
  return parsed;
}
export async function observation(read: Read, id: Identity, clock = Date.now, absent = false): Promise<Observation> {
  const { body: account, ledger: pin } = await read('/accounts/' + id.recipient);
  if (pin === null || !/^[1-9][0-9]{0,9}$/.test(pin)) throw new Error('source malformed');
  const ledger = Number(pin);
  if (ledger > 4294967295) throw new Error('source malformed');
  const other = (await read('/ledgers/' + pin)).body;
  if (other.sequence !== ledger) throw new Error('source ledger mismatch');
  const close = time(other.closed_at),
    now = clock(),
    age = now - close;
  if (!Number.isFinite(now) || age < -15000 || age > 90000) throw new Error('stale or future observation');
  return {
    ledger,
    closedAt: new Date(close).toISOString(),
    observedAt: new Date(now).toISOString(),
    expiresAt: close + 90000,
    value: line(account, id, absent),
    account,
  };
}
