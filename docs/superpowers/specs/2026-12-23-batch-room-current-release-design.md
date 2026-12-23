# Batch Room — current-release design record (RETROSPECTIVE)

**DO NOT DISPATCH**: these are retrospective, unapproved verification artifacts, not a new approved build/Idea Forge/Architect baton. Current Step 1 remains blocked pending proper stage review. Historical archive plans and manifest are not dispatch inputs. Step 0 remains BLOCKED (selected brief not recovered).

Base: `c3ac5cfff91a97c05cba5ea1b880f27a416f7ca7`. Prepared 2026-12-23 from public release tree, not historical design approval. Existing code is not changed.
## Problem and goal
Payout operators upload a CSV, receive a per-row readiness verdict that accounts for cumulative balances, reserves, liabilities and fees, and export unsigned XDR. No app signing or submission.
## Scope and architecture
CSV parser src/csv.ts (maximum 1,000 rows, 256 KiB); exact stroop arithmetic src/money.ts; read-only Testnet Horizon state src/horizon.ts; ordered pure checks src/preflight.ts; unsigned XDR chunks of at most 100 operations src/export.ts; snapshot replay src/snapshot.ts; CLI scripts/cli.ts and browser web/app.ts.
Single static browser app + CLI where present, public Horizon dependency. No proprietary account backend.
## Data flow and error boundaries
web/sample.json and evidence/testnet.json; README links original Testnet transactions; live verifier confirmed all recorded hashes and current verdicts except a fee-less rejected submission that has no ledger record.
No mainnet, signing in the app, execution guarantee, partial subset optimization, account/ledger changes after read handled; a recorded sample is explicitly not current and export is unavailable in replay. Fixture creation signs with disposable Testnet keys and is not part of this verification.
## Design decisions
Choose this documented existing architecture instead of inventing a contract; actual code and README are the evidence. Earlier prototype and present release differ, so old plan tasks must not be replayed. Current public source and read-only verification only. Keep operational writes, wallets, faucet and submission gates outside this repair.
## Acceptance
Install lockfile, compile/build, run offline unit tests, and perform existing read-only verification. Browser status separately reported; no inferred CI, deployment or original TDD approval. An independent review of current documentation is required before dispatching any new build task. No historical review assertion added.
