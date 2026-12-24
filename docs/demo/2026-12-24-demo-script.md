<!-- demo-script-schema: v2 -->
# Batch Room — demo script

## 0 — Production card

| field | value |
|---|---|
| Project | Batch Room |
| Event | Stellar Hacks: Full Orbit |
| Target length | 1:30 |
| Resolution / fps | 1920×1080 @ 30 |
| Voice | Kokoro ONNX · af_heart |
| Music | off |
| Wallet on camera | N/A · read-only |
| Upload target | Local review only |
| Layout | framed · 1360×765 |
| Assembly | compose |
| Schema | v2 |

## 1 — Story & time budget

Prove: The recorded payout list identifies eleven blocked rows before anyone signs.
Money shot: scene S2.

| criterion | weight | seconds |
|---|---|---|
| Working product | 30 | 27 |
| Innovation | 25 | 22.5 |
| Market fit | 25 | 22.5 |
| Code quality | 20 | 18 |

## 2 — Pre-flight — set up before recording

| # | item | how to verify | ✓ |
|---|---|---|---|
| 1 | App running | Hosted build, no local server. Open https://bitnormie01.github.io/batch-room/ and https://github.com/bitnormie01/batch-room and verify project headings. | ✓ |
| 2 | Demo data | Check the public Testnet example against the README. Confirm the saved example shows seventeen rows with eleven blocked. | ✓ |
| 3 | Wallet state | N/A. Public examples only, no signing or funding. | ✓ |
| 4 | Browser hygiene | New headless context at 1360×765, no login, storage state or extensions. | ✓ |
| 5 | Desktop hygiene | No desktop capture. Check the viewport for private data and notifications. | ✓ |
| 6 | Capture toolchain | See the session card below. Require row 20 before capture. | ✓ |
| 7 | Assets | Text title “Batch Room”, Full Orbit outro and QR for https://github.com/bitnormie01/batch-room. No logo or music. | ✓ |

Session card · 2026-12-24 · Step 2.5. Rows 9, 11, 16 and 19 passed with Node 22.21, npm 10.9, Python 3.13, over 35 GiB free and FFmpeg 8.1.1 with libx264, AAC and subtitles. Rows 5, 6, 8, 10, 12 and 13 are inapplicable for local headless capture with Kokoro. Row 20 subsequently passed with Chromium 161.0.8219.4 and Playwright FFmpeg.

## 3 — Shot list

| id | title | seconds | visual (route/action/window) | narration cue | driver | wallet verbs | gate assertion | retakes | take |
|---|---|---|---|---|---|---|---|---|---|
| S0 | Batch Room | 5.9 | showCard title | S0 One bad payment… | recorder | — | Project and claim visible | 3 | 1 |
| S1 | Before payroll goes out | 18.6 | Open the payout page and inspect sender and CSV fields | S1 Imagine preparing a… | recorder | — | Live and recorded sample options visible | 3 | 1 |
| S2 | Eleven rows need attention | 24.9 | Run the recorded sample and inspect totals and row explanations | S2 This is a… | recorder | — | the saved example shows seventeen rows with eleven blocked | 3 | 1 |
| S3 | Read the list in order | 20.0 | Trace the line limit warning and show the README op_line_full rule | S3 Suppose two payments… | recorder | — | Trustline limit and earlier rows explained | 3 | 1 |
| S4 | Review before exporting | 13.2 | Show recorded mode warning and README live export instructions | S4 Use the saved… | recorder | — | Recorded mode clearly distinguished from live export | 3 | 1 |
| S5 | Try it yourself | 5.4 | showCard outro | S5 Scan for the… | recorder | — | Full Orbit and repository QR visible | 3 | 1 |

## 4 — Narration script

**S0** · words: 12 · planned: 5.0s @ ~2.4 w/s · tone: conversational · gloss: CSV → C S V
1. One bad payment can stop an entire batch.
2. Which rows need fixing?

**S1** · words: 38 · planned: 15.8s @ ~2.4 w/s · tone: conversational · gloss: CSV → C S V
1. Imagine preparing a payout file for seventeen recipients.
2. Checking that each address looks right is a useful start.
3. You also need to know whether each account can receive its payment.
4. Batch Room checks those conditions together before signing.

**S2** · words: 51 · planned: 21.2s @ ~2.4 w/s · tone: conversational · gloss: CSV → C S V
1. This is a saved Stellar Testnet example, so nothing gets sent.
2. Eleven of the seventeen rows would fail.
3. Look at the reason beside each one.
4. A missing account needs a different fix from a missing trustline.
5. Even a recipient who accepts the asset can run out of room for another payment.

**S3** · words: 41 · planned: 17.1s @ ~2.4 w/s · tone: conversational · gloss: CSV → C S V
1. Suppose two payments go to the same account.
2. Each might fit by itself, yet together they exceed the recipient’s limit.
3. Batch Room counts the room used by earlier rows.
4. That explains why checking every payment in isolation can miss a failure.

**S4** · words: 27 · planned: 11.2s @ ~2.4 w/s · tone: conversational · gloss: CSV → C S V
1. Use the saved report to understand the warnings.
2. Run a fresh ledger check before exporting unsigned transactions for eligible rows.
3. The recorded example keeps that export disabled.

**S5** · words: 11 · planned: 4.6s @ ~2.4 w/s · tone: conversational · gloss: CSV → C S V
1. Scan for the payout sample and the tests behind each warning.

## 5 — Assembly plan

Cut directly from the title through S1, S2, S3 and S4 to the S5 repository card. Use compose with high-contrast sentence captions below the footage and a separate SRT. Music off. Normalize to −14 LUFS with finish.py and export 1080p H.264 to exports/demo-final.mp4 per references/demo-stack.md.

## 6 — QC record

| check | scene(s) | pass/fail | note |
|---|---|---|---|
| money shot visible | S2 | pass | Verified against the public sample or linked Testnet evidence |
| text legible at 1080p | S0–S5 | pass | Reviewed scene frames and browser screenshots |
| captions present + synced | S0–S5 | pass | Sentence clips and SRT checked against the script |
| no capture yellow border | S0–S5 | N/A | Browser capture only |
| no secret / no address that shouldn't be on screen | S0–S5 | pass | Public examples and public identifiers only |
| per-scene duration within budget | S0–S5 | pass | Actual seconds in order: 6.0, 18.7, 25.0, 20.1, 13.3, 5.5 |
| total duration within ±10% | S0–S5 | pass | 88.5 seconds |
| audio present, loudness sane | S0–S5 | pass | AAC 48 kHz, -14.7 LUFS |
| pointer visible at every click | S0–S5 | pass | Recorder pointer used for app interactions |
| title and captions clear of the product | S0–S5 | pass | Framed layout |
| narration matches the recorded result | S0–S5 | pass | Claims checked against the captured results |
| page errors reviewed (each listed with a verdict) | S0–S5 | pass | No page errors |

## 7 — Publish block

| field | value |
|---|---|
| Upload target + account | Local only, no upload authorized |
| Title | Batch Room — Eleven rows need attention |
| Description | The recorded payout list identifies eleven blocked rows before anyone signs. Try it at https://bitnormie01.github.io/batch-room/ Source https://github.com/bitnormie01/batch-room · Public Stellar Testnet examples and prior results; synthetic voice Kokoro af_heart; no sped-up footage. Music attribution is inapplicable. |
| Tags | Stellar, Full Orbit, Testnet, Batch Room |
| Disclosures | Public Stellar Testnet examples and prior results; synthetic voice Kokoro af_heart; no sped-up footage |
| Visibility | unlisted |
| URL | TBD |
| Verified logged-out | TBD |
| Resolves | submission-draft demo video URL |

## 8 — Status ledger

| date | event | by |
|---|---|---|
| 2026-12-24 | scripted | demo-studio |
| 2026-12-24 | approved | Project owner in chat, including Kokoro af_heart |
| 2026-12-24 | pre-flight verified | Demo Studio, six headless scene checks passed |
| 2026-12-24 | narrated (kokoro-onnx full, af_heart) | Demo Studio |
| 2026-12-24 | recorded (6/6 scenes) | Demo Studio |
| 2026-12-24 | assembled | Demo Studio |
| 2026-12-24 | finished (I=-14.7 LUFS) | Demo Studio |
| 2026-12-24 | rehearsed (silent preview) | Demo Studio |
| 2026-12-24 | QC passed [residuals:  human watch and listening pending] | Demo Studio |
