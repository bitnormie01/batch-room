/**
 * Creates the Testnet fixture with fresh throwaway keys and records its public evidence.
 *
 * Every network write is claimed on disk before it is sent, so running this again after a
 * timeout or crash only reads from Horizon. It never sends the same step twice.
 */
import { Account, Asset, Keypair, Operation, TransactionBuilder } from '@stellar/stellar-sdk';
import type { Transaction } from '@stellar/stellar-sdk';
import { writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { lineFullAt } from '../src/evidence.ts';
import { endpoint, ORIGIN, PASSPHRASE } from '../src/horizon.ts';
import type { Read } from '../src/horizon.ts';
import { identity, record } from '../src/inputs.ts';
import type { Identity } from '../src/inputs.ts';
import { assertEnvelope, txId } from '../src/receipt.ts';
import type { Intent } from '../src/receipt.ts';
import { attemptFunding, originalFunding, reconcileCreation, submitOnce } from './funding.ts';
import { ASSET, LIMIT, makeIntent, precheck } from './intent.ts';
import { claimed, once, readRecord, reserve } from './once.ts';

const FRIENDBOT = 'https://friendbot.stellar.org/';
export type Post = (url: string, body: URLSearchParams) => Promise<Record<string, unknown>>;
export type Net = { connect: () => Promise<Read>; post: Post };
export type Keys = { issuer: Keypair; recipient: Keypair; holder: Keypair };
type Role = keyof Keys;

export const httpPost: Post = async (url, body) => {
  const response = await fetch(url, { method: 'POST', body, redirect: 'error', signal: AbortSignal.timeout(30_000) });
  const reply = record(await response.json());
  if (response.status !== 200) {
    const codes = JSON.stringify(
      (reply.extras as { result_codes?: unknown } | undefined)?.result_codes ?? reply.detail,
    );
    throw new Error(new URL(url).host + ' answered ' + response.status + ': ' + codes);
  }
  return reply;
};
const live: Net = { connect: () => endpoint(fetch, 30_000), post: httpPost };

/** Generates the keys once and keeps them in the (git-ignored) run folder. */
export function loadKeys(dir: string): Keys {
  if (!claimed(dir, 'keys')) {
    reserve(
      dir,
      'keys.json',
      JSON.stringify({
        issuer: Keypair.random().secret(),
        recipient: Keypair.random().secret(),
        holder: Keypair.random().secret(),
      }) + '\n',
    );
  }
  const saved = readRecord(dir, 'keys.json');
  const load = (role: Role) => Keypair.fromSecret(String(saved[role]));
  return { issuer: load('issuer'), recipient: load('recipient'), holder: load('holder') };
}

/** Funds one account through Friendbot and returns the funding transaction hash. */
export async function fund(dir: string, role: Role, account: string, net: Net): Promise<string> {
  const reply = role + '-faucet-response.json';
  if (!claimed(dir, role + '-faucet')) {
    await attemptFunding(dir, role, account, await net.connect(), async () => {
      const funded = await net.post(FRIENDBOT, new URLSearchParams({ addr: account }));
      if (typeof funded.hash !== 'string' || funded.successful !== true) throw new Error('faucet response unproved');
      reserve(dir, reply, JSON.stringify({ account, hash: funded.hash }) + '\n');
    });
  }
  if (!claimed(dir, role + '-faucet-response')) {
    throw new Error(
      'Friendbot outcome unknown and will not be repeated. Delete ' + dir + ' to start over with new keys.',
    );
  }
  return originalFunding(await net.connect(), account, readRecord(dir, reply));
}

async function submit(net: Net, envelope: Transaction): Promise<void> {
  const reply = await net.post(ORIGIN + '/transactions', new URLSearchParams({ tx: envelope.toXdr() }));
  if (reply.hash !== txId(envelope) || reply.successful !== true) throw new Error('submission not confirmed');
}

/** Sends exactly one changeTrust ROOM 100 (first run) and then proves it from public reads. */
export async function createTrustline(dir: string, id: Identity, signer: Keypair, net: Net) {
  if (!claimed(dir, 'change-trust')) {
    const pre = await precheck(await net.connect(), id);
    // Ledger time, not the local clock: a minTime ahead of the network is rejected as tx_too_early.
    const from = Math.floor(Date.parse(pre.view.closedAt) / 1000);
    const { envelope, intent, sequence } = makeIntent(
      id,
      pre.sequence,
      String(from),
      String(from + 600),
      pre.view.ledger,
    );
    // The public intent is sealed before anything is signed.
    reserve(dir, 'intent.json', JSON.stringify({ ...intent, sequence }) + '\n');
    await submitOnce(dir, intent.hash, async () => {
      assertEnvelope(envelope, intent);
      envelope.sign(signer);
      await submit(net, envelope);
    });
  }
  const sealed = readRecord(dir, 'intent.json');
  const intent: Intent = {
    ...identity(sealed),
    hash: String(sealed.hash),
    fee: String(sealed.fee),
    minTime: String(sealed.minTime),
    maxTime: String(sealed.maxTime),
    preLedger: Number(sealed.preLedger),
  };
  const result = await reconcileCreation(dir, intent, net.connect, () => {});
  if (result.status !== 'captured-room')
    throw new Error('trustline created, but the 100 ROOM of room could not be confirmed now');
  return { intent, capture: result.capture };
}

/** A second line that is partly used: balance 30 and an open offer to buy 10 more, so room is 60. */
export async function createPartlyUsed(dir: string, issuer: Keypair, holder: Keypair, net: Net): Promise<string> {
  if (!claimed(dir, 'partly-used')) {
    const read = await net.connect();
    const { sequence } = (await read('/accounts/' + holder.publicKey())).body;
    const asset = new Asset(ASSET, issuer.publicKey());
    const envelope = new TransactionBuilder(new Account(holder.publicKey(), String(sequence)), {
      fee: '1000',
      networkPassphrase: PASSPHRASE,
    })
      .setTimebounds(0, Math.floor(Date.now() / 1000) + 600)
      .addOperation(Operation.changeTrust({ asset, limit: LIMIT }))
      .addOperation(
        Operation.payment({ source: issuer.publicKey(), destination: holder.publicKey(), asset, amount: '30' }),
      )
      .addOperation(
        Operation.manageBuyOffer({ selling: Asset.native(), buying: asset, buyAmount: '10', price: '0.01' }),
      )
      .build();
    const hash = txId(envelope);
    reserve(dir, 'partly-used-intent.json', JSON.stringify({ hash }) + '\n');
    await once(dir, 'partly-used', hash, async () => {
      envelope.sign(holder, issuer);
      await submit(net, envelope);
    });
  }
  const hash = String(readRecord(dir, 'partly-used.json').id);
  const transaction = (await (await net.connect())('/transactions/' + hash)).body;
  if (transaction.hash !== hash || transaction.successful !== true) throw new Error('partly used line unproved');
  return hash;
}

/**
 * Sends the over-limit batch (25, 25, 20 into 60 ROOM of room) for real. Stellar records it as failed,
 * which confirms on-chain what the read-only check predicted.
 */
export async function sendOverLimit(dir: string, issuer: Keypair, holder: Keypair, net: Net): Promise<string> {
  if (!claimed(dir, 'over-limit')) {
    const read = await net.connect();
    const { sequence } = (await read('/accounts/' + issuer.publicKey())).body;
    const asset = new Asset(ASSET, issuer.publicKey());
    const builder = new TransactionBuilder(new Account(issuer.publicKey(), String(sequence)), {
      fee: '1000',
      networkPassphrase: PASSPHRASE,
    }).setTimebounds(0, Math.floor(Date.now() / 1000) + 600);
    for (const amount of ['25', '25', '20']) {
      builder.addOperation(Operation.payment({ destination: holder.publicKey(), asset, amount }));
    }
    const envelope = builder.build();
    await once(dir, 'over-limit', txId(envelope), async () => {
      envelope.sign(issuer);
      // Horizon answers 400 for a failed transaction. The ledger record read below is the evidence.
      await submit(net, envelope).catch(() => {});
    });
  }
  const hash = String(readRecord(dir, 'over-limit.json').id);
  const transaction = (await (await net.connect())('/transactions/' + hash)).body;
  if (lineFullAt(transaction, hash) !== 3) throw new Error('over-limit batch was not rejected with line full');
  return hash;
}

export async function buildFixture(dir: string, net: Net = live) {
  const keys = loadKeys(dir);
  const funding: Record<string, string> = {};
  for (const role of ['issuer', 'recipient', 'holder'] as const) {
    funding[role] = await fund(dir, role, keys[role].publicKey(), net);
    console.log('funded ' + role.padEnd(9) + ' ' + keys[role].publicKey() + '  tx ' + funding[role]);
  }
  const id = identity({ recipient: keys.recipient.publicKey(), issuer: keys.issuer.publicKey(), code: ASSET });
  const { intent, capture } = await createTrustline(dir, id, keys.recipient, net);
  console.log('trustline created: ' + ORIGIN + '/transactions/' + intent.hash);
  const hash = await createPartlyUsed(dir, keys.issuer, keys.holder, net);
  console.log('partly used line:  ' + ORIGIN + '/transactions/' + hash);
  const rejected = await sendOverLimit(dir, keys.issuer, keys.holder, net);
  console.log('over-limit batch rejected on-chain: ' + ORIGIN + '/transactions/' + rejected);
  const { fee, minTime, maxTime, preLedger } = intent;
  return {
    ...capture,
    intent: { fee, minTime, maxTime, preLedger },
    funding,
    partlyUsed: { recipient: keys.holder.publicKey(), hash, rejected },
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const dir = resolve(process.argv[2] ?? '.testnet');
  buildFixture(dir)
    .then(evidence => {
      // Public, derived data only, so it may be rewritten; keys and claims never are.
      writeFileSync(join(dir, 'evidence.json'), JSON.stringify(evidence, null, 2) + '\n');
      console.log('\nPublic evidence: ' + join(dir, 'evidence.json'));
      console.log('Show it in the app:  npm start -- ' + join(dir, 'evidence.json'));
    })
    .catch((e: unknown) => {
      console.error('Stopped: ' + (e instanceof Error ? e.message : String(e)));
      console.error('Running again only re-reads steps already sent; nothing is sent twice.');
      console.error('To start over with new throwaway keys, delete ' + dir + '.');
      process.exitCode = 1;
    });
}
