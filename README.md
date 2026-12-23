<!-- readme-schema: R1-web-app v1 + event-overlay -->
# Batch Room

Check a whole Stellar payout list against the ledger before you sign it.

## Demo

**Live page (Testnet, no keys, nothing is sent):** https://bitnormie01.github.io/batch-room/

[![Demo video: Batch Room checking a 17-row payout list on Stellar Testnet](docs/demo/thumbnail.png)](docs/demo/batch-room-demo.mp4)

**Check a whole Stellar payout list against the ledger before you sign it.**

A Stellar transaction holds up to 100 payments and is all-or-nothing: one recipient without a trustline, or
one trustline too small, and nobody in that transaction is paid, while the fee is still charged. Batch Room
reads the sender and every recipient from Horizon, walks your CSV in order, and tells you which rows would
fail, with the network's own result code and a fix. It then exports the rows that would go through as
unsigned transactions. It never sees a key and never sends anything. Stellar Testnet only.

## What it does

Payout operators upload a CSV, receive a per-row readiness verdict that accounts for cumulative balances, reserves, liabilities and fees, and export unsigned XDR. No app signing or submission.

### Who it is for

Whoever runs a payout from a spreadsheet in Stellar assets: a grants or aid program, a DAO or community
rewards round, a contractor payroll, and especially teams whose recipients use their own wallets, so that
trustlines, limits and authorization are outside the sender's control.

### Why this is needed

What the sources below show is that these failures are a known part of paying on Stellar. They are not a
measurement of how often they cost anyone money, and no payout team has been interviewed or has used this.

- The SDP [troubleshooting guide](https://developers.stellar.org/docs/platforms/stellar-disbursement-platform/admin-guide/troubleshooting)
  lists missing trustlines, missing accounts and an underfunded distribution account as payment failures,
  fixed by repairing the cause and retrying.
- Stellar's [trustline guide](https://developers.stellar.org/docs/build/guides/basics/verify-trustlines) says to
  make sure the recipient has a trustline before sending.
- A December 2026 change to the official JavaScript SDK added
  [`preflightPayment`](https://github.com/stellar/js-stellar-sdk/pull/1929); the
  [issue behind it](https://github.com/stellar/js-stellar-sdk/issues/1601) says these errors arrive only after
  submission. It checks one payment at a time.
- Other projects have filed the same problem: [NFTopia](https://github.com/NFTopia-Foundation/nftopia-stellar/issues/837),
  [LancePay](https://github.com/davedumto/LancePay/issues/2078).

What Batch Room adds to a single-payment check is the list: rows that are fine alone but not together
(shared trustline room, the sender's balance, the reserve and fees), one report, and ready-to-sign chunks.

## Quickstart

```sh
npm ci
npm start
```

Open http://127.0.0.1:4173. See How to run for the full instructions.

## Built at Stellar Hacks: Full Orbit

Stellar Hacks: Full Orbit; single open pool. Public release contains this project’s current implementation; earlier archive evidence is distinct. AI assistance used.

## How it works

### What it checks

| Code | When | Proven on Testnet |
|---|---|---|
| `op_no_destination` | the account does not exist | yes |
| `op_low_reserve` | `create_account` below two base reserves | yes |
| `op_no_trust` | no trustline for the asset | yes |
| `op_not_authorized` | the issuer has not authorized the recipient | yes |
| `op_line_full` | over the trustline limit, counting balance, open buy offers and earlier rows | yes |
| `op_src_no_trust`, `op_src_not_authorized` | the sender cannot send that asset | yes |
| `op_underfunded` | the sender's balance, less open sell offers and earlier rows; for XLM also less the minimum balance (with sponsorship) and fees | yes, to the stroop |
| `tx_insufficient_balance` | no spendable XLM for the fee | yes, rejected at submission |
| `memo_required` | the recipient asks for a memo ([SEP-29](https://github.com/stellar/stellar-protocol/blob/master/ecosystem/sep-0029.md)) | a wallet convention: the network accepts it |
| `memo_needs_own_transaction`, `self_payment`, `invalid_row` | the row cannot go into a shared transaction, moves nothing, or cannot be read | not network rules |

It also warns about rows that repeat exactly.

### How it works

| Path | What it does |
|---|---|
| [src/preflight.ts](src/preflight.ts) | The rules: a pure function from rows and account state to a verdict per row, in exact 64-bit stroops |
| [src/csv.ts](src/csv.ts) | CSV parsing; a bad row is reported, never silently dropped |
| [src/horizon.ts](src/horizon.ts) | Read-only Horizon client (passphrase check, rate-limit retry) |
| [src/export.ts](src/export.ts) | Unsigned transaction XDR and the report CSV |
| [web/](web) | The static page; the browser talks to Horizon directly |
| [scripts/](scripts) | CLI, local server, build, Testnet fixture and verifier |

`npm run build` writes a self-contained static site to `dist/`, which any static host can serve.

```sh
npm run typecheck
npm test              # rules, parsing, export; offline
npm run test:browser  # the built page in your installed Chrome; offline (BROWSER_CHANNEL=msedge for Edge)
```

### CSV

```csv
id,destination,amount,asset
pay-01,G...,40,USDX:G...issuer
pay-02,G...,5,XLM
```

`asset` is `XLM` or `CODE:ISSUER`, and may be left out if you choose a default asset. Up to 1000 rows and
256 KiB. Muxed `M...` destinations are accepted.

A [Stellar Disbursement Platform](https://github.com/stellar/stellar-disbursement-platform-backend) file
that already holds wallet addresses (`walletAddress`, `id`, `amount`, with `phone` or `email`) is also read:
give the disbursement's asset as the default. Rows with a `walletAddressMemo` are reported as needing their
own transaction. SDP files that identify people only by phone or email cannot be checked, because no wallet
exists until the person registers. The column names follow SDP's parser as of 9 December 2026; this tool
was not run against an SDP instance.

### Proof on Stellar Testnet

No contracts: classic accounts, trustlines and offers. `npm run setup` builds two identical sets of
accounts. It submits real transactions from one set and stops if the network disagrees with the prediction;
the other set stays untouched for the sample (sender
[`GDUPAI…VIEM`](https://stellar.expert/explorer/testnet/account/GDUPAIRCKEJYVACV3454BVXB74IURP7E6QLELIPWV6AJW4A2TVKQVIEM)).

| What was sent | Result | Transaction |
|---|---|---|
| The whole 17-row sample list as one transaction | fails; all 17 operation codes are the predicted ones (the SEP-29 row succeeds, as the table above says) | [`b6b30502…`](https://stellar.expert/explorer/testnet/tx/b6b305029591335bd85022efd489d07eec8129efc5e50b8737ab091cdb8fe57e) |
| The ready rows exported by the app (account creation on), signed and submitted unchanged | all succeed | [`dd06ffe4…`](https://stellar.expert/explorer/testnet/tx/dd06ffe44ff4e99551a18765b8472d78bf679f67c87aaffbdc87a37abe298083) |
| A 230-row list, exported as 100 + 100 + 30 operations | all succeed | [`a7dda52d…`](https://stellar.expert/explorer/testnet/tx/a7dda52d25d53a6ff105413a1de1551cc5614616b513a88fc46c425707da218e) [`654f453d…`](https://stellar.expert/explorer/testnet/tx/654f453d227d4fa6ac1c582bffca24755af2888226cef1e73dbcb599937828a8) [`2228e322…`](https://stellar.expert/explorer/testnet/tx/2228e32279ba3c587439acec17fb903298c06f01e061363760a009bdd5be7383) |
| XLM: balance minus reserve minus a 100-stroop fee | succeeds | [`7660151c…`](https://stellar.expert/explorer/testnet/tx/7660151c16b7d98f1a328611f24c8102a6ae4c23ef41b741cd90bbe510ddc944) |
| XLM: one stroop more | `op_underfunded` | [`f2a360a7…`](https://stellar.expert/explorer/testnet/tx/f2a360a77b39627f590cce1ea640fd0d6ac3afae46819646b5419ada43f096bc) |
| `create_account` with 0.5 XLM | `op_low_reserve` | [`233e46ed…`](https://stellar.expert/explorer/testnet/tx/233e46ed37549846dad550596f3eb6283685126726459d8e07ded1e1807e7ca8) |
| Neither sender nor recipient holds the asset | `op_no_trust` (the recipient is checked first) | [`9ce3e051…`](https://stellar.expert/explorer/testnet/tx/9ce3e05141469e4f095c11b3aee9fc751ca9d5f5f98e701a91326f6ec8d5e107) |
| A payment from an account with no spendable XLM | `tx_insufficient_balance` at submission, so there is no ledger record | — |

Check all of it with no keys. This re-reads each transaction, decodes its result codes, and re-runs the
sample against the live ledger:

```sh
npm run verify
```

Rebuild everything under fresh keys (a few minutes, one Friendbot call):

```sh
npm run setup
npm start -- .testnet/sample.json
npm run verify -- .testnet/evidence.json
```

Testnet is reset from time to time. The
[networks page](https://developers.stellar.org/docs/networks) said on 23 December 2026 that no further
resets were scheduled for 2026 and none had been announced for 2027. After a reset, use `npm run setup`.

## Tech stack

Node.js ≥22.12; npm; TypeScript 5.8.3; Stellar SDK 17.4.0; esbuild 0.28.2; Playwright-core 1.66.1.

## Run locally

See [How to run](#how-to-run).

## How to run

### Try it

You need Node.js 22.12 or newer. No accounts, keys or environment variables.

```sh
git clone https://github.com/bitnormie01/batch-room.git
cd batch-room
npm ci
npm start
```

Open <http://127.0.0.1:4173> and press **Run the sample (live Testnet)**: 17 rows in XLM and four issued
assets, 11 of which would not go through. Tick **Create missing accounts** to see one more row become a
`create_account`. **Build unsigned XDR** exports the ready rows.

If Testnet has been reset or is down, **Run the recorded sample** replays the saved ledger state, clearly
marked as not current and without export. Set `PORT` if 4173 is taken.

The same check from a terminal (exit code 0: everything ready, 1: something is blocked, 2: could not check):

```sh
npm run check -- list.csv --from G... --asset USDX:G... --create-missing --out out
```

## Roadmap

### Limits and what is not done

- **A check, not a guarantee.** Accounts can change between the check and your payment.
- Rows are judged in file order; a later smaller row can be ready after an earlier one is blocked. It does not
  search for the largest possible subset.
- The fee is budgeted at your full bid per operation. The network often charges less, so the XLM verdict is
  conservative by that difference. Surge pricing above your bid makes a transaction not get in; that is not
  predicted.
- One sending account. No channel accounts, fee-bumps, sponsorship of recipients, claimable balances, path
  payments or contract (`C...`) destinations.
- It does not sign or submit, and does not track which chunks you have submitted. If one is rejected, later
  sequence numbers are invalid: check again, and remove rows already paid.
- A multisig sender's signature thresholds are not checked.
- Testnet only; the Horizon address and passphrase are fixed in the code.
- The automated tests use a stand-in Horizon built from the recorded sample. The live checks are
  `npm run verify` and `npm run setup`.

## License

[MIT](LICENSE)
