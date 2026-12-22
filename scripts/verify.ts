/** Re-reads every Testnet reference from Horizon and re-runs the sample check. No keys, no writes. */
import { readFileSync } from 'node:fs';
import { check, evaluate } from '../src/check.ts';
import { httpGet } from '../src/horizon.ts';
import { getJson, operationCodes } from './lib.ts';

const evidence = JSON.parse(readFileSync(process.argv[2] ?? 'evidence/testnet.json', 'utf8'));
let failures = 0;
const say = (ok: boolean, text: string) => {
  if (!ok) failures++;
  console.log((ok ? 'ok    ' : 'FAIL  ') + text);
};

for (const proof of evidence.proofs) {
  if (!proof.inLedger) {
    console.log(`skip  ${proof.name}: rejected at submission, so there is no ledger record to read`);
    continue;
  }
  const { status, body } = await getJson('/transactions/' + proof.transaction);
  const actual = status === 200 ? operationCodes(String(body.result_xdr)) : null;
  say(
    JSON.stringify(actual) === JSON.stringify(proof.expected),
    `${proof.name}: ${proof.transaction}` + (status === 200 ? '' : ` (Horizon ${status}; was Testnet reset?)`),
  );
}

try {
  const { parsed, observed, report } = await check(httpGet(), {
    sender: evidence.sample.sender,
    csv: evidence.sample.csv,
  });
  const codes = (r: typeof report) => JSON.stringify(r.results.map(x => x.code ?? x.operation));
  say(
    codes(report) === JSON.stringify(evidence.sample.expected.plain),
    'live sample check gives the recorded verdicts',
  );
  const creating = evaluate(parsed, observed, { sender: '', csv: '', createMissing: true });
  say(
    codes(creating) === JSON.stringify(evidence.sample.expected.createMissing),
    'live sample check with account creation gives the recorded verdicts',
  );
} catch (e) {
  say(false, 'live sample check: ' + (e as Error).message + ' (run `npm run setup` after a Testnet reset)');
}

console.log(failures ? `\n${failures} check(s) failed.` : '\nAll references check out.');
process.exitCode = failures ? 1 : 0;
