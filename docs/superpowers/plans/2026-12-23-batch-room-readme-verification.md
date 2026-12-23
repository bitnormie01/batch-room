# readme verification plan — RETROSPECTIVE

**DO NOT DISPATCH**: these are retrospective, unapproved verification artifacts, not a new approved build/Idea Forge/Architect baton. Current Step 1 remains blocked pending proper stage review. Historical archive plans and manifest are not dispatch inputs. Step 0 remains BLOCKED (selected brief not recovered).

**Goal:** Verify README schema R1-web-app v1 + event-overlay.
**Architecture:** Current static release; check only existing committed code. No historical red-to-green claim.
**Tech Stack:** Node.js ≥22.12; npm; TypeScript 5.8.3; Stellar SDK 17.4.0; esbuild 0.28.2; Playwright-core 1.66.1.
**Source spec:** docs/superpowers/specs/2026-12-23-batch-room-current-release-design.md
---
### Task 5: Verify README schema R1-web-app v1 + event-overlay

**Files:**
- Test: `README.md`

**Depends on:** Task 2, Task 3

**Effort:** low

**Provides:**
**Requires:**

- [ ] **Step 1: Verify base.** Ensure the current release and installed locked dependencies match the design record; inspect existing files without edits.
- [ ] **Step 2: Check the concrete R1-web-app v1 + event-overlay headings:** # Batch Room, ## Demo, ## What it does, ## Quickstart, ## Built at Stellar Hacks: Full Orbit, ## How it works, ## Tech stack, ## Run locally, ## How to run, ## Roadmap, ## License. All original proof/demo links retained; only documentation reorganized; no unresolved post-build output asserted.

- [ ] **Step 3: Run current acceptance gate**
      Run: `python3 -c "from pathlib import Path; import re; s=Path('README.md').read_text(); p=re.sub(r'(?ms)^\x60{3}.*?^\x60{3}[^\n]*','',s); h=re.findall(r'(?m)^#{1,2} .+$',p); assert h==['# Batch Room', '## Demo', '## What it does', '## Quickstart', '## Built at Stellar Hacks: Full Orbit', '## How it works', '## Tech stack', '## Run locally', '## How to run', '## Roadmap', '## License']; assert '<!-- readme-schema: R1-web-app v1 + event-overlay -->' in s; print('PASS')"`
      Expected: PASS
- [ ] **Step 4: Commit (kernel-performed — no agent runs this)**
      Verification only; no tracked product change expected (allow_empty). The kernel rechecks the declared scope. Do not fabricate a historical task commit.
      Message: `docs: verify batch-room readme current release`
