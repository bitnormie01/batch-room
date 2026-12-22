/** `npm run check -- list.csv --from G...`: the same check as the page. Exit 1 if any row is blocked. */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { check, FEE_PER_OP } from '../src/check.ts';
import { reportCsv, transactions } from '../src/export.ts';
import { httpGet } from '../src/horizon.ts';

const usage = 'npm run check -- list.csv --from G... [--asset CODE:ISSUER] [--create-missing] [--out folder]';
try {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      from: { type: 'string' },
      asset: { type: 'string' },
      'create-missing': { type: 'boolean' },
      out: { type: 'string' },
    },
  });
  if (positionals.length !== 1 || !values.from) throw new Error('Usage: ' + usage);
  const { report, observed } = await check(httpGet(), {
    sender: values.from,
    csv: readFileSync(positionals[0], 'utf8'),
    defaultAsset: values.asset,
    createMissing: values['create-missing'],
  });
  for (const r of report.results) {
    console.log(
      `line ${r.row.line} ${r.row.id}: ${r.status === 'ready' ? 'ready' : `BLOCKED ${r.code}. ${r.reason} Fix: ${r.fix}`}`,
    );
  }
  for (const warning of report.warnings) console.log('warning: ' + warning);
  console.log(`\n${report.ready} ready, ${report.blocked} blocked (ledger ${observed.ledger}).`);
  if (values.out) {
    mkdirSync(values.out, { recursive: true });
    writeFileSync(join(values.out, 'report.csv'), reportCsv(report));
    const chunks = transactions(report.results, observed.sender, observed.accounts.get(observed.sender)!.sequence, {
      feePerOp: FEE_PER_OP,
      validUntil: Math.floor(Date.now() / 1000) + 3600,
    });
    chunks.forEach((chunk, i) => writeFileSync(join(values.out!, `transaction-${i + 1}.xdr`), chunk.xdr + '\n'));
    console.log(`Wrote report.csv and ${chunks.length} unsigned transaction(s) to ${values.out}.`);
  }
  process.exitCode = report.blocked ? 1 : 0;
} catch (e) {
  console.error((e as Error).message);
  process.exitCode = 2;
}
