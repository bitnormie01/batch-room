# Batch Room

[![Demo video: Batch Room checking a grant list against live Stellar Testnet](docs/demo/thumbnail.png)](docs/demo/batch-room-demo.mp4)

**Find the first grant that won't fit, before sending anything.**

A Stellar trustline only accepts so much of an asset. A payment past that fails with `op_line_full`, and
because a Stellar transaction is atomic, one such payment takes the whole batch down with it. Batch Room
reads the recipient's trustline from Horizon, walks your grant list in order, and names the first grant
that does not fit and by how much. It is read-only: no keys, no signing, nothing sent.

```
room = limit − balance − buying liabilities
```

That last term is easy to miss: an open offer to buy the asset reserves room that a balance check
does not show.

## Who it is for

Teams that send an issued asset in batches (grant programs, payouts, rewards, anchors) to accounts
whose trustline limit was set on purpose, or that already hold the asset or have open offers for it.

If a recipient kept the default maximum limit, everything will fit and you do not need this tool.

## Proof on Stellar Testnet

No contracts: this uses classic trustlines. Asset `ROOM`, issuer
[`GAWDQRVE…TU7IAY`](https://stellar.expert/explorer/testnet/account/GAWDQRVEJY4DLPAYTFLCEAKILLZ5UXFTPR5QMC5LZSL6AJMTHDGU7IAY).

| What | Transaction |
|---|---|
| Empty line created: `changeTrust ROOM` with limit 100 | [`a174a998…1d994f`](https://stellar.expert/explorer/testnet/tx/a174a9988a8c9ba8eb02080b9b88f5116a9052a0e42b60e486ce5f38ec1d994f) |
| Partly used line: limit 100, paid 30, open offer to buy 10 | [`cf6bf101…9d938a`](https://stellar.expert/explorer/testnet/tx/cf6bf10145d205b389943a2ee9b79def1b8e221731d3d457ba73f441af9d938a) |
| Grants of 25, 25 and 20 sent to that line: **failed**, third payment `line full` | [`bb59fcae…2d004a`](https://stellar.expert/explorer/testnet/tx/bb59fcae52491c5e4671389b0d588d903f36fd5417e8395e3527b6db882d004a) |

The last row is the point: the three grants total 70, below the limit of 100, yet the network rejects
them. Batch Room reports the same thing beforehand: room 60, third grant 10 over.

Full account addresses and hashes are in [evidence/testnet.json](evidence/testnet.json).

## How to run

You need Node.js 22.12 or newer and internet access to `horizon-testnet.stellar.org`. No environment
variables, accounts or keys.

```sh
git clone https://github.com/bitnormie01/batch-room.git
cd batch-room
npm ci
npm start
```

Open <http://127.0.0.1:4173>, choose **Example: partly used line**, then **Check batch**. Then try
**Example: empty line**. You can also enter any Testnet account that has a trustline, and paste or load a
list in this form:

```csv
grant_id,amount
Grant-01,25
Grant-02,25
```

Set `PORT` if 4173 is taken.

### Check the proof without trusting this repo's UI

```sh
npm run verify
```

This needs no keys. It re-reads Horizon and checks that the recorded transaction is exactly one
`changeTrust ROOM 100` that created a trustline, runs both example lists against the current lines, and
confirms that the over-limit batch failed with `line full`.

### Make your own fixture (optional, about a minute)

```sh
npm run setup
npm start -- .testnet/evidence.json
npm run verify -- .testnet/evidence.json
```

`setup` generates throwaway keys, funds them with Friendbot and repeats all the transactions above under
your own accounts. Keys stay in the git-ignored `.testnet/` folder. Each network write is recorded on
disk before it is sent, so running `setup` again after a timeout or crash only reads; it never sends the
same step twice. Delete `.testnet/` to start over.

### Tests

```sh
npm test
npm run typecheck
```

The tests are offline and use mocked Horizon responses. The live checks are `npm run verify` and
`npm run setup`.

## How it works

| Path | What it does |
|---|---|
| [src/horizon.ts](src/horizon.ts) | Read-only Horizon client: Testnet passphrase check, size and time limits, and the balance tied to a ledger less than 90 seconds old |
| [src/capacity.ts](src/capacity.ts) | Exact seven-decimal integer math (`BigInt`, no floating point) and the ordered walk through the list |
| [src/server.ts](src/server.ts) | Local web server on loopback, with host, origin and content security checks |
| [src/receipt.ts](src/receipt.ts), [src/evidence.ts](src/evidence.ts) | Prove that a recorded transaction, operation and effect are the intended ones |
| [scripts/](scripts) | `setup` and `verify` |

A live result disappears from the page after 90 seconds, or as soon as you change an input, so an old
"fits" is not mistaken for a current one.

## Limits and what is not done

- **A check, not a guarantee.** The line can change between the check and the payment.
- It checks the recipient's trustline only: not the sender's balance, fees or XLM reserves.
- One recipient and one asset per check, up to 100 grants (16 KiB).
- Classic trustlines only. No native XLM, contract-account (`C…`) balances or muxed (`M…`) addresses.
- A missing or not fully authorized trustline gives an error, not a room figure.
- Testnet only; the Horizon address and passphrase are fixed in the code.
- **Use saved observation** replays the recorded state of the empty example line. It is labelled
  "not current" and is never substituted for a failed live read.
- Nothing is mocked when the app runs. Only the automated tests use mocks.

## License

[MIT](LICENSE)
