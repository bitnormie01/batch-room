import { Account, Keypair, TransactionBuilder, xdr } from '@stellar/stellar-sdk';
import type { Operation } from '@stellar/stellar-sdk';
import { HORIZON, PASSPHRASE } from '../src/horizon.ts';

export type Submitted = { hash: string; inLedger: boolean; code: string };
export type Signed = ReturnType<InstanceType<typeof TransactionBuilder>['build']>;

const snake = (name: string) => name.replace(/[A-Z]/g, c => '_' + c.toLowerCase());

/** Per-operation result codes of a ledger transaction, in the names Horizon and the app use. */
export function operationCodes(resultXdr: string): { transaction: string; operations: string[] } {
  const { result } = xdr.TransactionResult.fromXdr(resultXdr, 'base64');
  const transaction = snake(result.type);
  if (result.type !== 'txFailed' && result.type !== 'txSuccess') return { transaction, operations: [] };
  const operations = result.results.map(op => {
    if (op.type !== 'opInner') return snake(op.type);
    const tr = op.tr as unknown as Record<string, { type: string }> & { type: string };
    const inner = tr[tr.type + 'Result'].type.slice(tr.type.length);
    return 'op' + snake(inner);
  });
  return { transaction, operations };
}

export async function getJson(path: string): Promise<{ status: number; body: Record<string, unknown> }> {
  const response = await fetch(HORIZON + path, { signal: AbortSignal.timeout(30_000) });
  return { status: response.status, body: (await response.json()) as Record<string, unknown> };
}

/** Submits a signed envelope and reports what Horizon said. A rejected or failed one is not an exception. */
export async function submit(envelope: Signed): Promise<Submitted> {
  const hash = Buffer.from(envelope.hash()).toString('hex');
  const response = await fetch(HORIZON + '/transactions', {
    method: 'POST',
    body: new URLSearchParams({ tx: envelope.toEnvelope().toXDR('base64') }),
    signal: AbortSignal.timeout(60_000),
  });
  const reply = (await response.json()) as { extras?: { result_codes?: { transaction?: string } }; title?: string };
  if (response.status === 200) return { hash, inLedger: true, code: 'tx_success' };
  const code = reply.extras?.result_codes?.transaction;
  // A timeout can still end up in the ledger, so ask before deciding.
  for (let i = 0; i < 10; i++) {
    if ((await getJson('/transactions/' + hash)).status === 200) {
      return { hash, inLedger: true, code: code ?? 'see ledger' };
    }
    if (response.status === 400) break;
    await new Promise(done => setTimeout(done, 3000));
  }
  return { hash, inLedger: false, code: code ?? String(reply.title ?? response.status) };
}

export async function send(
  source: Keypair,
  operations: ReturnType<(typeof Operation)['payment']>[],
  signers: Keypair[] = [],
  fee = 1000,
): Promise<Submitted> {
  const { body } = await getJson('/accounts/' + source.publicKey());
  const builder = new TransactionBuilder(new Account(source.publicKey(), String(body.sequence)), {
    fee: String(fee),
    networkPassphrase: PASSPHRASE,
  }).setTimeout(120);
  for (const op of operations) builder.addOperation(op);
  const envelope = builder.build();
  envelope.sign(source, ...signers);
  return submit(envelope);
}

export async function mustSend(...args: Parameters<typeof send>): Promise<string> {
  const result = await send(...args);
  if (result.code !== 'tx_success') throw new Error(`setup transaction ${result.hash} failed: ${result.code}`);
  return result.hash;
}
