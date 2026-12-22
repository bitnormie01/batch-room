import { StrKey } from '@stellar/stellar-sdk';
import { parseAmount } from './money.ts';

export const MAX_ROWS = 1000;
export const MAX_BYTES = 262_144;

/** `XLM`, or `CODE:ISSUER`. */
export type AssetKey = string;

export type Row = {
  /** Line number in the file; the header is line 1. */
  line: number;
  id: string;
  destination: string;
  /** The underlying G account. Differs from `destination` only for muxed (M...) addresses. */
  account: string;
  amount: bigint;
  asset: AssetKey;
  memo: string;
  /** Set when the row cannot be read; such a row is reported as blocked, never dropped. */
  problem?: string;
};

export type Parsed = { rows: Row[]; format: 'batch-room' | 'sdp-wallet-address' };

/** RFC 4180 records: quoted fields may hold commas, quotes ("") and line breaks. */
export function records(text: string): string[][] {
  const out: string[][] = [];
  let record: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') field += c;
      else if (text[i + 1] === '"') {
        field += '"';
        i++;
      } else quoted = false;
    } else if (c === '"' && field === '') quoted = true;
    else if (c === ',') {
      record.push(field);
      field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      record.push(field);
      out.push(record);
      record = [];
      field = '';
    } else field += c;
  }
  if (quoted) throw new Error('The CSV has an unclosed quote.');
  if (field !== '' || record.length) {
    record.push(field);
    out.push(record);
  }
  return out;
}

export function assetKey(text: string): AssetKey | null {
  const value = text.trim();
  if (value === 'XLM' || value === 'native') return 'XLM';
  const [code, issuer, extra] = value.split(':');
  if (extra !== undefined || !/^[A-Za-z0-9]{1,12}$/.test(code) || !issuer) return null;
  return StrKey.isValidEd25519PublicKey(issuer) ? code + ':' + issuer : null;
}

/** The G account behind a G or M address, or null. */
function underlying(address: string): string | null {
  if (StrKey.isValidEd25519PublicKey(address)) return address;
  if (!StrKey.isValidMed25519PublicKey(address)) return null;
  // A muxed address is the 32-byte account key followed by an 8-byte id.
  return StrKey.encodeEd25519PublicKey(StrKey.decodeMed25519PublicKey(address).subarray(0, 32) as Buffer);
}

const KNOWN = ['id', 'amount', 'asset', 'destination', 'walletAddress', 'walletAddressMemo', 'phone', 'email'];

/**
 * Reads a payout list. Two layouts are accepted:
 * - `id,destination,amount,asset` (asset optional when a default asset is given);
 * - a Stellar Disbursement Platform file that already carries wallet addresses (`walletAddress`, `id`,
 *   `amount`, plus `phone` or `email`). SDP picks one asset per disbursement, so a default asset is needed.
 */
export function parseBatch(text: string, defaultAsset?: string): Parsed {
  if (new TextEncoder().encode(text).length > MAX_BYTES) throw new Error('The file is larger than 256 KiB.');
  const [header, ...body] = records(text.replace(/^\uFEFF/, '')).filter(r => r.some(f => f.trim() !== ''));
  if (!header) throw new Error('The file is empty.');
  const columns = new Map<string, number>();
  header.forEach((name, i) => {
    const key = name.trim();
    if (!KNOWN.includes(key)) return;
    if (columns.has(key)) throw new Error(`The column "${key}" appears more than once.`);
    columns.set(key, i);
  });
  const sdp = columns.has('walletAddress');
  if (!sdp && !columns.has('destination')) {
    throw new Error(
      columns.has('phone') || columns.has('email')
        ? 'This SDP file identifies people by phone or email only. SDP learns their wallet when they register, so there is no account to check yet.'
        : 'The header needs a "destination" (or SDP "walletAddress") column.',
    );
  }
  for (const needed of ['id', 'amount']) {
    if (!columns.has(needed)) throw new Error(`The header needs an "${needed}" column.`);
  }
  if (!body.length) throw new Error('The file has a header but no rows.');
  if (body.length > MAX_ROWS) throw new Error(`The file has ${body.length} rows; the limit is ${MAX_ROWS}.`);

  const fallback = defaultAsset?.trim() ? assetKey(defaultAsset) : null;
  if (defaultAsset?.trim() && !fallback) throw new Error('The default asset must be XLM or CODE:ISSUER.');

  const rows = body.map((cells, i): Row => {
    const cell = (name: string) => cells[columns.get(name) ?? -1]?.trim() ?? '';
    const destination = cell(sdp ? 'walletAddress' : 'destination');
    const account = underlying(destination);
    const amount = parseAmount(cell('amount'));
    const written = cell('asset');
    const asset = written ? assetKey(written) : fallback;
    let problem: string | undefined;
    if (cells.length !== header.length) problem = `has ${cells.length} fields, the header has ${header.length}`;
    else if (!account) {
      problem = StrKey.isValidContract(destination)
        ? 'is a contract address; a classic payment cannot pay it'
        : 'destination is not a valid Stellar address';
    } else if (amount === null || amount === 0n) {
      problem = 'amount must be a positive number with at most 7 decimals';
    } else if (!asset) {
      problem = written ? 'asset must be XLM or CODE:ISSUER' : 'has no asset and no default asset was chosen';
    }
    return {
      line: i + 2,
      id: cell('id'),
      destination,
      account: account ?? '',
      amount: amount ?? 0n,
      asset: asset ?? '',
      memo: cell('walletAddressMemo'),
      problem,
    };
  });
  return { rows, format: sdp ? 'sdp-wallet-address' : 'batch-room' };
}
