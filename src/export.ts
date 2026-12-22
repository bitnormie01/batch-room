/** Turns the ready rows into unsigned transactions, and the whole report into CSV. */
import { Account, Asset, Operation, TransactionBuilder } from '@stellar/stellar-sdk';
import type { AssetKey } from './csv.ts';
import { PASSPHRASE } from './horizon.ts';
import { formatAmount } from './money.ts';
import type { Report, Result } from './preflight.ts';

export const OPS_PER_TRANSACTION = 100;

export type Chunk = { xdr: string; hash: string; sequence: string; operations: number; lines: number[] };

function asset(key: AssetKey): Asset {
  if (key === 'XLM') return Asset.native();
  const [code, issuer] = key.split(':');
  return new Asset(code, issuer);
}

const hex = (bytes: Uint8Array) => [...bytes].map(b => b.toString(16).padStart(2, '0')).join('');

export function operation({ row, operation }: Result) {
  return operation === 'create_account'
    ? Operation.createAccount({ destination: row.account, startingBalance: formatAmount(row.amount) })
    : Operation.payment({ destination: row.destination, asset: asset(row.asset), amount: formatAmount(row.amount) });
}

/**
 * Ready rows as unsigned envelopes of at most 100 operations, with consecutive sequence numbers.
 * They must be signed and submitted in order.
 */
export function transactions(
  results: Result[],
  sender: string,
  sequence: string,
  options: { feePerOp: bigint; validUntil: number },
): Chunk[] {
  const ready = results.filter(r => r.status === 'ready');
  const source = new Account(sender, sequence);
  const chunks: Chunk[] = [];
  for (let i = 0; i < ready.length; i += OPS_PER_TRANSACTION) {
    const part = ready.slice(i, i + OPS_PER_TRANSACTION);
    const builder = new TransactionBuilder(source, {
      fee: options.feePerOp.toString(),
      networkPassphrase: PASSPHRASE,
    }).setTimebounds(0, options.validUntil);
    for (const result of part) builder.addOperation(operation(result));
    const built = builder.build();
    chunks.push({
      xdr: built.toEnvelope().toXDR('base64'),
      hash: hex(built.hash()),
      sequence: built.sequence,
      operations: part.length,
      lines: part.map(r => r.row.line),
    });
  }
  return chunks;
}

/** A spreadsheet must not run a cell as a formula. */
function cell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? "'" + value : value;
  return /[",\r\n]/.test(safe) ? '"' + safe.replaceAll('"', '""') + '"' : safe;
}

export function reportCsv(report: Report): string {
  const rows = report.results.map(({ row, status, operation, code, reason, fix }) =>
    [
      String(row.line),
      row.id,
      row.destination,
      row.problem ? '' : formatAmount(row.amount),
      row.asset,
      status,
      status === 'ready' ? operation : (code ?? ''),
      reason ?? '',
      fix ?? '',
    ]
      .map(cell)
      .join(','),
  );
  return ['line,id,destination,amount,asset,status,code,reason,fix', ...rows, ''].join('\n');
}
