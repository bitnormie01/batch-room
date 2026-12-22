import { StrKey } from '@stellar/stellar-sdk';
export type Identity = {
  recipient: string;
  issuer: string;
  code: string;
  assetType: 'credit_alphanum4' | 'credit_alphanum12';
};
export type Grant = { id: string; units: bigint };
export const MAX = 9223372036854775807n;
export const SAC_SCALE = 10000000n;
export function record(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new Error('invalid object');
  return value as Record<string, unknown>;
}
function account(v: unknown): v is string {
  return typeof v === 'string' && /^G[A-Z2-7]{55}$/.test(v) && StrKey.isValidEd25519PublicKey(v);
}
export function identity(raw: unknown): Identity {
  const { recipient, issuer, code } = record(raw);
  if (
    !account(recipient) ||
    !account(issuer) ||
    recipient === issuer ||
    typeof code !== 'string' ||
    !/^[A-Za-z0-9]{1,12}$/.test(code)
  )
    throw new Error('invalid asset identity');
  return { recipient, issuer, code, assetType: code.length <= 4 ? 'credit_alphanum4' : 'credit_alphanum12' };
}
export function units(value: unknown): bigint {
  if (typeof value !== 'string' || !/^\d{1,12}(?:\.\d{1,7})?$/.test(value)) throw new Error('invalid amount');
  const [a, b = ''] = value.split('.');
  const n = BigInt(a) * SAC_SCALE + BigInt(b.padEnd(7, '0'));
  if (n > MAX) throw new Error('amount too large');
  return n;
}
export function amount(n: bigint): string {
  return (n / SAC_SCALE).toString() + '.' + (n % SAC_SCALE).toString().padStart(7, '0');
}
export function batch(raw: unknown): Grant[] {
  if (typeof raw !== 'string' || Buffer.byteLength(raw) > 16384) throw new Error('invalid file');
  const rows = raw.replace(/\r\n/g, '\n').split('\n');
  if (rows.at(-1) === '') rows.pop();
  if (rows.shift() !== 'grant_id,amount' || rows.length < 1 || rows.length > 100) throw new Error('invalid file');
  const seen = new Set<string>();
  return rows.map(line => {
    const cells = line.split(',');
    if (cells.length !== 2 || !/^[A-Za-z0-9_-]{1,40}$/.test(cells[0]) || seen.has(cells[0]))
      throw new Error('invalid row');
    const n = units(cells[1]);
    if (n === 0n) throw new Error('zero grant');
    seen.add(cells[0]);
    return { id: cells[0], units: n };
  });
}
