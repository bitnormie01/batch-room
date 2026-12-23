# proof verification plan — RETROSPECTIVE

**DO NOT DISPATCH**: these are retrospective, unapproved verification artifacts, not a new approved build/Idea Forge/Architect baton. Current Step 1 remains blocked pending proper stage review. Historical archive plans and manifest are not dispatch inputs. Step 0 remains BLOCKED (selected brief not recovered).

**Goal:** Verify existing Testnet evidence without keys.
**Architecture:** Current static release; check only existing committed code. No historical red-to-green claim.
**Tech Stack:** Node.js ≥22.12; npm; TypeScript 5.8.3; Stellar SDK 17.4.0; esbuild 0.28.2; Playwright-core 1.66.1.
**Source spec:** docs/superpowers/specs/2026-12-23-batch-room-current-release-design.md
---
### Task 3: Verify existing Testnet evidence without keys

**Files:**
- Test: `scripts/verify.ts`
- Test: `evidence/testnet.json`

**Depends on:** Task 1

**Effort:** high
**Model tier:** top

**Provides:**
**Requires:**

- [ ] **Step 1: Verify base.** Ensure the current release and installed locked dependencies match the design record; inspect existing files without edits.
- [ ] **Step 2: Use only the existing keyless read-only script.** No account, signing, faucet, deploy, mainnet write or fresh receipt command.

- [ ] **Step 3: Run current acceptance gate**
      Run: `npm run verify && printf 'PASS\n'`
      Expected: PASS
- [ ] **Step 4: Commit (kernel-performed — no agent runs this)**
      Verification only; no tracked product change expected (allow_empty). The kernel rechecks the declared scope. Do not fabricate a historical task commit.
      Message: `docs: verify batch-room proof current release`
