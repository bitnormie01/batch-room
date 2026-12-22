import { StrKey } from '@stellar/stellar-sdk';
import { record, units } from '../src/inputs.ts';
import { AccountMissing } from '../src/horizon.ts';
import type { Read } from '../src/horizon.ts';
import { verify } from '../src/evidence.ts';
import type { History } from '../src/evidence.ts';
import type { Intent } from '../src/receipt.ts';
import { once, readRecord } from './once.ts';

/** Claims the faucet call, and only calls it if Horizon says the account does not exist yet. */
export async function attemptFunding(
  root: string,
  role: string,
  account: string,
  read: Read,
  request: () => Promise<void>,
): Promise<void> {
  await once(root, role + '-faucet', account, async () => {
    try {
      await read('/accounts/' + account);
    } catch (e) {
      if (!(e instanceof AccountMissing) || e.account !== account) throw e;
      await request();
      return;
    }
    throw new Error('account already exists or returned unexpected success; stop');
  });
}

export async function submitOnce(root: string, hash: string, action: () => Promise<void>): Promise<void> {
  await once(root, 'change-trust', hash, action);
}

/** Read-only: proves the one claimed changeTrust from its public hash. */
export async function reconcileCreation(
  root: string,
  intent: Intent,
  readFactory: () => Promise<Read>,
  retain: (facts: History) => void,
) {
  const claim = readRecord(root, 'change-trust.json');
  if (claim.id !== intent.hash || claim.attemptClaimed !== true) throw new Error('unclaimed proof');
  return verify(await readFactory(), intent, Date.now, retain);
}

/** Read-only: proves that the funding transaction really created this account. */
export async function originalFunding(read: Read, account: string, reply: unknown): Promise<string> {
  if (!reply) throw new Error('setup response unknown; stop');
  const { account: recipient, hash } = record(reply);
  if (recipient !== account || typeof hash !== 'string' || !/^[0-9a-f]{64}$/.test(hash))
    throw new Error('invalid original setup response');
  const path = '/transactions/' + hash,
    tx = (await read(path)).body,
    ledger = tx.ledger,
    n = tx.operation_count;
  if (
    tx.hash !== hash ||
    tx.successful !== true ||
    typeof ledger !== 'number' ||
    !Number.isInteger(ledger) ||
    ledger <= 0 ||
    ledger > 4294967295 ||
    typeof n !== 'number' ||
    !Number.isInteger(n) ||
    n < 1 ||
    n > 10
  )
    throw new Error('original funding transaction unproved');
  // Need a full first page, not any unrelated successful transaction or unrelated operation.
  const raw = record((await read(path + '/operations')).body._embedded).records;
  if (!Array.isArray(raw) || raw.length !== n) throw new Error('incomplete original funding operations');
  const ops = raw.map(record);
  if (
    ops.some(
      op =>
        typeof op.id !== 'string' ||
        !/^[1-9][0-9]{0,19}$/.test(op.id) ||
        op.transaction_hash !== hash ||
        op.transaction_successful !== true,
    ) ||
    new Set(ops.map(op => op.id)).size !== n
  )
    throw new Error('contradictory funding operations');
  const created = ops.filter(op => op.type === 'create_account' && op.account === account);
  if (
    created.length !== 1 ||
    typeof created[0].funder !== 'string' ||
    !StrKey.isValidEd25519PublicKey(created[0].funder) ||
    created[0].source_account !== created[0].funder ||
    units(created[0].starting_balance) <= 0n
  )
    throw new Error('native funding destination unproved');
  const state = await read('/accounts/' + account),
    r = state.body;
  if (
    r.id !== account ||
    r.account_id !== account ||
    !Array.isArray(r.balances) ||
    !state.ledger ||
    !/^[1-9][0-9]{0,9}$/.test(state.ledger) ||
    Number(state.ledger) < ledger ||
    Number(state.ledger) > 4294967295
  )
    throw new Error('funding readback unproved');
  const natives = r.balances.map(record).filter(x => x.asset_type === 'native');
  if (natives.length !== 1 || units(natives[0].balance) <= 0n) throw new Error('native funding readback unproved');
  return hash;
}
