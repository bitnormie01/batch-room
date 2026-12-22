/**
 * The check itself: a pure function from (rows, observed account state) to a verdict per row.
 *
 * It walks the rows in file order the way the network applies operations in one transaction: a row that
 * would fail changes nothing, a row that passes uses up the sender's funds and the destination's room.
 * Destination checks come before sender checks, matching the result codes Testnet returns.
 */
import type { AssetKey, Row } from './csv.ts';
import { formatAmount, MAX } from './money.ts';

export type TrustLine = { balance: bigint; limit: bigint; buying: bigint; selling: bigint; authorized: boolean };

export type AccountState = {
  sequence: string;
  subentries: number;
  sponsoring: number;
  sponsored: number;
  memoRequired: boolean;
  native: { balance: bigint; buying: bigint; selling: bigint };
  lines: Map<AssetKey, TrustLine>;
};

/** `null` means the account does not exist on the network. */
export type Accounts = Map<string, AccountState | null>;

export type Options = {
  baseReserve: bigint;
  /** Fee bid per operation, in stroops. */
  feePerOp: bigint;
  /** Turn an XLM payment to a missing account into `create_account`. */
  createMissing: boolean;
};

export type Code =
  | 'invalid_row'
  | 'memo_needs_own_transaction'
  | 'memo_required'
  | 'self_payment'
  | 'op_no_destination'
  | 'op_low_reserve'
  | 'op_no_trust'
  | 'op_not_authorized'
  | 'op_line_full'
  | 'op_src_no_trust'
  | 'op_src_not_authorized'
  | 'op_underfunded'
  | 'tx_insufficient_balance';

export type Result = {
  row: Row;
  status: 'ready' | 'blocked';
  operation: 'payment' | 'create_account';
  code?: Code;
  reason?: string;
  fix?: string;
};

export type Total = { asset: AssetKey; requested: bigint; ready: bigint; available: bigint | null };

export type Report = {
  results: Result[];
  ready: number;
  blocked: number;
  totals: Total[];
  xlm: { balance: bigint; minimum: bigint; selling: bigint; spendable: bigint; fees: bigint };
  warnings: string[];
};

export function minimumBalance(a: AccountState, baseReserve: bigint): bigint {
  return BigInt(2 + a.subentries + a.sponsoring - a.sponsored) * baseReserve;
}

const code = (asset: AssetKey) => asset.split(':')[0];
const short = (address: string) => address.slice(0, 4) + '...' + address.slice(-4);

export function preflight(rows: Row[], sender: string, accounts: Accounts, options: Options): Report {
  const source = accounts.get(sender);
  if (!source) throw new Error('The sending account does not exist on Testnet.');
  const { baseReserve, feePerOp } = options;
  const minimum = minimumBalance(source, baseReserve);
  const spendable = source.native.balance - minimum - source.native.selling;

  let xlm = spendable;
  let fees = 0n;
  const assets = new Map<AssetKey, bigint>(); // what the sender can still send
  const rooms = new Map<string, bigint>(); // what each destination can still receive
  const created = new Set<string>();
  const totals = new Map<AssetKey, Total>();
  const warnings: string[] = [];
  const seen = new Map<string, number>();

  const results = rows.map((row): Result => {
    const blocked = (c: Code, reason: string, fix: string): Result => ({
      row,
      status: 'blocked',
      operation: 'payment',
      code: c,
      reason,
      fix,
    });
    if (row.problem) return blocked('invalid_row', `Line ${row.line} ${row.problem}.`, 'Correct the row in the file.');

    const { account, asset, amount } = row;
    const native = asset === 'XLM';
    const issuer = asset.split(':')[1];

    let total = totals.get(asset);
    if (!total) {
      const line = source.lines.get(asset);
      const available = native
        ? spendable > 0n
          ? spendable
          : 0n
        : sender === issuer
          ? null
          : line
            ? line.balance - line.selling
            : 0n;
      total = { asset, requested: 0n, ready: 0n, available };
      totals.set(asset, total);
    }
    total.requested += amount;

    const key = [row.destination, asset, amount, row.id].join(' ');
    const twin = seen.get(key);
    if (twin) warnings.push(`Line ${row.line} repeats line ${twin} exactly. Check it is not paid twice.`);
    else seen.set(key, row.line);

    if (row.memo) {
      return blocked(
        'memo_needs_own_transaction',
        'This row has a memo. A memo belongs to a whole transaction, not to one payment.',
        'Send this payment in its own transaction with the memo.',
      );
    }
    if (account === sender) {
      return blocked('self_payment', 'The destination is the sending account; nothing would move.', 'Remove the row.');
    }

    const destination = accounts.get(account);
    if (destination === undefined) throw new Error('Missing account state for ' + account);
    if (destination?.memoRequired && row.destination === account) {
      return blocked(
        'memo_required',
        'The destination asks senders for a memo (SEP-29). The network accepts the payment without one, but the recipient may not credit it.',
        'Get the memo (or a muxed M... address) from the recipient and send this payment separately.',
      );
    }

    let operation: Result['operation'] = 'payment';
    if (destination === null && !created.has(account)) {
      if (!native) {
        return blocked(
          'op_no_destination',
          'The destination account does not exist.',
          `The recipient must create the account and add a ${code(asset)} trustline.`,
        );
      }
      if (!options.createMissing) {
        return blocked(
          'op_no_destination',
          'The destination account does not exist, so it cannot be paid.',
          amount >= 2n * baseReserve
            ? 'Turn on "create missing accounts" to send create_account instead.'
            : `Send at least ${formatAmount(2n * baseReserve)} XLM with "create missing accounts" on.`,
        );
      }
      if (amount < 2n * baseReserve) {
        return blocked(
          'op_low_reserve',
          `A new account needs at least ${formatAmount(2n * baseReserve)} XLM.`,
          `Raise the amount to ${formatAmount(2n * baseReserve)} XLM or more.`,
        );
      }
      operation = 'create_account';
    }

    // Room to receive. The asset's own issuer needs no trustline: paying it destroys the tokens.
    const roomKey = account + ' ' + asset;
    let room: bigint | undefined;
    if (operation === 'payment' && account !== issuer) {
      const line = destination?.lines.get(asset);
      if (native) {
        room = rooms.get(roomKey) ?? MAX - (destination ? destination.native.balance + destination.native.buying : 0n);
      } else if (!line) {
        return blocked(
          'op_no_trust',
          `The destination has no ${code(asset)} trustline.`,
          `The recipient must add a trustline to ${code(asset)} from ${short(issuer)} (it locks ${formatAmount(baseReserve)} XLM of theirs).`,
        );
      } else if (!line.authorized) {
        return blocked(
          'op_not_authorized',
          `The issuer has not authorized this ${code(asset)} trustline.`,
          `Ask the issuer (${short(issuer)}) to authorize it.`,
        );
      } else room = rooms.get(roomKey) ?? line.limit - line.balance - line.buying;
      if (amount > room) {
        const left = room > 0n ? room : 0n;
        return blocked(
          'op_line_full',
          `Only ${formatAmount(left)} ${code(asset)} of room is left here, counting earlier rows and open buy offers; this row is ${formatAmount(amount - left)} over.`,
          left > 0n
            ? `Send at most ${formatAmount(left)}, or the recipient raises the trustline limit.`
            : 'The recipient must raise the trustline limit first.',
        );
      }
    }

    let held: bigint | undefined;
    if (!native && sender !== issuer) {
      const line = source.lines.get(asset);
      if (!line) {
        return blocked(
          'op_src_no_trust',
          `The sending account holds no ${code(asset)} trustline.`,
          'Use the right sending account, or add the trustline and fund it.',
        );
      }
      if (!line.authorized) {
        return blocked(
          'op_src_not_authorized',
          `The sending account is not authorized to send ${code(asset)}.`,
          `Ask the issuer (${short(issuer)}) to authorize the sender.`,
        );
      }
      held = assets.get(asset) ?? line.balance - line.selling;
      if (amount > held) {
        return blocked(
          'op_underfunded',
          `The sender has ${formatAmount(held)} ${code(asset)} left after earlier rows and open sell offers; this row needs ${formatAmount(amount)}.`,
          `Fund the sender with ${formatAmount(amount - held)} more ${code(asset)}.`,
        );
      }
    }

    const cost = native ? amount + feePerOp : feePerOp;
    if (cost > xlm) {
      const left = xlm > 0n ? xlm : 0n;
      return blocked(
        native ? 'op_underfunded' : 'tx_insufficient_balance',
        `The sender has ${formatAmount(left)} XLM spendable above its ${formatAmount(minimum)} XLM reserve; this row needs ${formatAmount(cost)} including the fee.`,
        `Fund the sender with ${formatAmount(cost - left)} more XLM.`,
      );
    }

    xlm -= cost;
    fees += feePerOp;
    if (held !== undefined) assets.set(asset, held - amount);
    if (room !== undefined) rooms.set(roomKey, room - amount);
    if (operation === 'create_account') created.add(account);
    total.ready += amount;
    return { row, status: 'ready', operation };
  });

  const ready = results.filter(r => r.status === 'ready').length;
  return {
    results,
    ready,
    blocked: results.length - ready,
    totals: [...totals.values()],
    xlm: { balance: source.native.balance, minimum, selling: source.native.selling, spendable, fees },
    warnings,
  };
}
