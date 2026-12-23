<!-- demo-script-schema: v2 -->
# Batch Room — current replay script (new draft, not actual historic recording)
## 0 — Production card
| field | value |
|---|---|
| Project | Batch Room |
| Event | Stellar Hacks: Full Orbit |
| Target length | 0:45 |
| Resolution / fps | 1920×1080 @ 30 (target only) |
| Voice | none in this review |
| Music | off |
| Wallet on camera | no |
| Upload target | no new upload authorized |
| Layout | framed · 1920×1080 |
| Assembly | compose |
| Schema | v2 |
## 1 — Story & time budget
Prove: Run the sample live: 17 rows, 11 blocked; toggle account creation, build unsigned XDR for eligible rows. Do not submit. Money shot: scene S1.
| criterion | weight | seconds |
|---|---:|---:|
| Working product | 30 | 15 |
| Innovation | 25 | 11 |
| Market fit | 25 | 11 |
| Code quality | 20 | 8 |
## 2 — Pre-flight — set up before recording
| # | item | how to verify | ✓ |
|---:|---|---|---|
| 1 | App running | npm start at http://127.0.0.1:4173 | not recorded |
| 2 | Demo data | web/sample.json and evidence/testnet.json; README links original Testnet transactions; live verifier confirmed all recorded hashes and current verdicts except a fee-less rejected submission that has no ledger record. | read-only verifier PASS |
| 3 | Wallet state | not needed; do not create/sign | not applicable |
| 4 | Browser hygiene | fresh profile, no local secrets | pending |
| 5 | Desktop hygiene | separate consent required for capture | pending |
| 6 | Capture toolchain | current tollgate, re-probe recorder | pending |
| 7 | Assets | no new capture | pending |
## 3 — Shot list

| id | title | seconds | visual (route/action/window) | narration cue | driver | wallet verbs | gate assertion | retakes | take |
|---|---|---:|---|---|---|---|---|---:|---|
| S0 | Title card | 8 | showCard title | S0 Batch Room checks… | recorder | — | Title card visible | 3 | pending |
| S1 | Money shot | 15 | Click Run the recorded sample for safe replay, then show blocked row codes; live sample only if available. Export unsigned XDR only on live data. | S1 Open the sample… | recorder | — | Evidence/flags visible | 3 | pending |
| S2 | Why it differs | 10 | README and relevant output | S2 One payment can… | recorder | — | Product claim and caveats visible | 3 | pending |
| S3 | Run and proof | 8 | README run and evidence links | S3 Use the repository… | recorder | — | Keyless commands and evidence links visible | 3 | pending |
| S4 | Outro | 4 | showCard outro | S4 Batch Room is… | recorder | — | Repository title visible | 3 | pending |

## 4 — Narration script

**S0** · words: 16 · planned: 6.7s @ ~2.4 w/s · tone: plain · gloss: Stellar → STEL-er
1. Batch Room checks a payout list before signing.
2. One rejected row can block a whole transaction.

**S1** · words: 32 · planned: 13.3s @ ~2.4 w/s · tone: plain · gloss: Stellar → STEL-er
1. Open the sample and read the reason beside each blocked row.
2. These checks account for earlier rows, trustline limits and balance.
3. The live sample supports unsigned export; this recorded view does not.

**S2** · words: 28 · planned: 11.7s @ ~2.4 w/s · tone: plain · gloss: Stellar → STEL-er
1. One payment can look ready while the next exhausts a balance.
2. The check walks the list in order and reports each outcome.
3. It does not guarantee future success.

**S3** · words: 19 · planned: 7.9s @ ~2.4 w/s · tone: plain · gloss: Stellar → STEL-er
1. Use the repository commands to reproduce the read-only Testnet evidence.
2. No private keys are needed.
3. The link is public.

**S4** · words: 10 · planned: 4.2s @ ~2.4 w/s · tone: plain · gloss: Stellar → STEL-er
1. Batch Room is open source.
2. Read the limitations before use.

## 5 — Assembly plan
S0 → S1 → S2 → S3 → S4; hard cuts. Captions: on, sentence-timed, high contrast. Music: off. Finish: finish.py −14 LUFS; export 1080p h264, exports/demo-final.mp4. Mechanics: references/demo-stack.md. No assembly, recording or new upload performed.
## 6 — QC record
Existing tracked video MP4 is separate from this draft: 170.000 s, 1280×720 H.264 and AAC; SHA-256 `d06d405fb5db141857b37ef7fe66f9a9e19f64ddfa1614459f42161d76a5e64e` by local ffprobe / hash. No original recording approval, caption alignment, narration, visual content or per-scene QC inferred. Full frame/audio human review pending for any new recording.

| check | scene(s) | pass/fail | note |
|---|---|---|---|
| money shot visible | planned replay | N/A | Not recorded; no historical approval inferred |
| text legible at 1080p | planned replay | N/A | Not recorded; no historical approval inferred |
| captions present + synced | planned replay | N/A | Not recorded; no historical approval inferred |
| no capture yellow border | planned replay | N/A | Not recorded; no historical approval inferred |
| no secret / no address that shouldn't be on screen | planned replay | N/A | Not recorded; no historical approval inferred |
| per-scene duration within budget | planned replay | N/A | Not recorded; no historical approval inferred |
| total duration within ±10% | planned replay | N/A | Not recorded; no historical approval inferred |
| audio present, loudness sane | planned replay | N/A | Not recorded; no historical approval inferred |
| pointer visible at every click | planned replay | N/A | Not recorded; no historical approval inferred |
| title and captions clear of the product | planned replay | N/A | Not recorded; no historical approval inferred |
| narration matches the recorded result | planned replay | N/A | Not recorded; no historical approval inferred |
| page errors reviewed (each listed with a verdict) | planned replay | N/A | Not recorded; no historical approval inferred |

## 7 — Publish block
| field | value |
|---|---|
| Upload target + account | none approved |
| Title | Batch Room — replay |
| Description | Read-only sample replay; music attribution: none |
| Tags | Stellar, Testnet, hackathon |
| Disclosures | synthetic sample data; no new voice rendered; sped-up footage none planned |
| Visibility | unlisted, if authorized in future |
| URL | TBD — new upload not authorized |
| Verified logged-out | TBD |
| Resolves | submission-draft demo video URL |

Existing tracked video: https://github.com/bitnormie01/batch-room/blob/main/docs/demo/batch-room-demo.mp4 . This is not the planned replay. No new upload or watch approval.

## 8 — Status ledger
| date | event | by |
|---|---|---|
| 2026-12-23 | scripted | documentation review (unapproved future replay; separate existing MP4 metadata observed) |
