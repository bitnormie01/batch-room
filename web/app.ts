import { check, evaluate } from '../src/check.ts';
import type { Checked, Request } from '../src/check.ts';
import { parseBatch } from '../src/csv.ts';
import { reportCsv, transactions } from '../src/export.ts';
import { httpGet } from '../src/horizon.ts';
import { formatAmount } from '../src/money.ts';
import { fromJson } from '../src/snapshot.ts';

type Sample = { recordedAt: string; sender: string; csv: string; snapshot: string };

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const sender = $<HTMLInputElement>('sender');
const asset = $<HTMLInputElement>('asset');
const fee = $<HTMLInputElement>('fee');
const csv = $<HTMLTextAreaElement>('csv');
const file = $<HTMLInputElement>('file');
const create = $<HTMLInputElement>('create');
const sampleButton = $<HTMLButtonElement>('sample');
const recordedButton = $<HTMLButtonElement>('recorded');
const checkButton = $<HTMLButtonElement>('check');

let sample: Sample | undefined;
let current: (Checked & { recorded?: string }) | undefined;
let generation = 0;
let built = '';

function el(tag: string, text = '', className = ''): HTMLElement {
  const node = document.createElement(tag);
  node.textContent = text;
  node.className = className;
  return node;
}
function status(text: string, error = false) {
  $('status').textContent = text;
  $('status').className = error ? 'error' : '';
}
function invalidate(message: string) {
  generation++;
  current = undefined;
  $('result').hidden = $('export').hidden = true;
  status(message);
}
function clearExport() {
  built = '';
  $('chunks').replaceChildren();
  $('export-note').textContent = '';
  $('all').hidden = true;
}

function request(): Request {
  const bid = Number(fee.value);
  if (!Number.isInteger(bid) || bid < 100 || bid > 1_000_000) {
    throw new Error('The fee bid must be a whole number from 100 to 1000000 stroops.');
  }
  return {
    sender: sender.value,
    csv: csv.value,
    defaultAsset: asset.value,
    createMissing: create.checked,
    feePerOp: BigInt(bid),
  };
}

const name = (key: string) =>
  key === 'XLM' || !key ? key : `${key.split(':')[0]} (${key.split(':')[1].slice(0, 4)}…)`;

function show() {
  if (!current) return;
  const { report, observed, parsed, recorded } = current;
  clearExport();
  $('result').hidden = false;
  $('export').hidden = report.ready === 0;
  $('verdict').textContent = report.blocked
    ? `${report.blocked} of ${report.results.length} rows would not go through. ${report.ready} are ready.`
    : report.ready === 1
      ? 'The 1 row is ready.'
      : `All ${report.ready} rows are ready.`;
  $('source').textContent =
    (recorded
      ? `RECORDED on ${recorded}, not current. `
      : `Read from Horizon Testnet at ledger ${observed.ledger} (${observed.closedAt}). `) +
    (parsed.format === 'sdp-wallet-address' ? 'Format: Disbursement Platform wallet-address file.' : '');

  $('totals')
    .querySelector('tbody')!
    .replaceChildren(
      ...report.totals
        .filter(t => t.asset)
        .map(t => {
          const tr = el('tr');
          tr.append(
            el('td', name(t.asset)),
            el('td', formatAmount(t.requested), 'num'),
            el('td', formatAmount(t.ready), 'num'),
            el('td', t.available === null ? 'issuer' : formatAmount(t.available), 'num'),
          );
          return tr;
        }),
    );
  const x = report.xlm;
  $('xlm').textContent =
    `Sender XLM: ${formatAmount(x.balance)} held, ${formatAmount(x.minimum)} locked as minimum balance, ` +
    `${formatAmount(x.selling)} in open sell offers, ${formatAmount(x.spendable)} spendable. ` +
    `Fees for the ready rows: at most ${formatAmount(x.fees)}.`;
  $('warnings').replaceChildren(...report.warnings.map(w => el('li', w)));

  $('rows')
    .querySelector('tbody')!
    .replaceChildren(
      ...report.results.map(r => {
        const tr = el('tr', '', r.status);
        const to = el('td', r.row.destination ? r.row.destination.slice(0, 6) + '…' + r.row.destination.slice(-4) : '');
        to.title = r.row.destination;
        const outcome = el('td');
        if (r.status === 'ready') {
          outcome.append(el('span', 'Ready', 'tag'));
          if (r.operation === 'create_account') outcome.append(el('span', ' · creates the account'));
        } else {
          outcome.append(
            el('span', 'Blocked', 'tag'),
            el('code', ' ' + r.code),
            el('div', r.reason),
            el('div', 'Fix: ' + r.fix, 'fix'),
          );
        }
        tr.append(
          el('td', String(r.row.line)),
          el('td', r.row.id),
          to,
          el('td', r.row.amount ? formatAmount(r.row.amount) : '', 'num'),
          el('td', name(r.row.asset)),
          outcome,
        );
        return tr;
      }),
    );
  $<HTMLButtonElement>('build').disabled = !!recorded;
  if (recorded) $('export-note').textContent = 'Export needs a live check: a recorded sequence number is out of date.';
  status('Check complete.');
}

async function run() {
  const mine = ++generation;
  current = undefined;
  $('result').hidden = $('export').hidden = true;
  checkButton.disabled = sampleButton.disabled = true;
  status('Reading Horizon Testnet…');
  try {
    const result = await check(httpGet(), request(), (done, total) => {
      if (mine === generation) status(`Reading accounts: ${done} of ${total}…`);
    });
    if (mine !== generation) return;
    current = result;
    show();
  } catch (e) {
    if (mine === generation) status((e as Error).message, true);
  } finally {
    checkButton.disabled = false;
    sampleButton.disabled = !sample;
  }
}

function fill(value: Sample) {
  invalidate('Sample loaded.');
  sender.value = value.sender;
  csv.value = value.csv;
  asset.value = '';
  fee.value = '1000';
  file.value = '';
}

sampleButton.addEventListener('click', () => {
  fill(sample!);
  void run();
});
recordedButton.addEventListener('click', () => {
  fill(sample!);
  const observed = fromJson(sample!.snapshot);
  const parsed = parseBatch(csv.value);
  current = { parsed, observed, report: evaluate(parsed, observed, request()), recorded: sample!.recordedAt };
  show();
});
$('form').addEventListener('submit', event => {
  event.preventDefault();
  void run();
});
$('form').addEventListener('input', event => {
  // The account-creation switch only changes how the same observation is judged.
  if (event.target === create && current) {
    current.report = evaluate(current.parsed, current.observed, request());
    show();
  } else invalidate('Values changed. Check again.');
});
file.addEventListener('change', async () => {
  const chosen = file.files?.[0];
  if (!chosen) return;
  invalidate('Reading the file…');
  const mine = generation;
  if (chosen.size > 262_144) return status('The file is larger than 256 KiB.', true);
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(await chosen.arrayBuffer());
    if (mine !== generation) return;
    csv.value = text;
    status('File loaded. Check it.');
  } catch {
    status('The file is not UTF-8 text.', true);
  }
});
$('only').addEventListener('change', () => {
  $('rows').classList.toggle('only-blocked', $<HTMLInputElement>('only').checked);
});

function download(filename: string, type: string, content: string) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([content], { type }));
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
$('report').addEventListener('click', () => {
  if (current) download('batch-room-report.csv', 'text/csv', reportCsv(current.report));
});

$('build').addEventListener('click', () => {
  if (!current || current.recorded) return;
  clearExport();
  if (Date.now() - Date.parse(current.observed.closedAt) > 5 * 60_000) {
    $('export-note').textContent = 'This check is more than 5 minutes old. Check the list again before exporting.';
    return;
  }
  const source = current.observed.accounts.get(current.observed.sender)!;
  const validUntil = Math.floor(Date.now() / 1000) + Number($<HTMLSelectElement>('valid').value);
  const chunks = transactions(current.report.results, current.observed.sender, source.sequence, {
    feePerOp: BigInt(fee.value),
    validUntil,
  });
  built = JSON.stringify({ network: 'testnet', sender: current.observed.sender, transactions: chunks }, null, 2);
  $('export-note').textContent =
    `${chunks.length} transaction(s), ${current.report.ready} operations. Unsigned. ` +
    'Sign each one (for example in Stellar Lab) and submit in order; if one is rejected, check the list again.';
  $('all').hidden = false;
  $('chunks').replaceChildren(
    ...chunks.map((chunk, i) => {
      const item = el('li');
      const box = el('textarea', chunk.xdr) as HTMLTextAreaElement;
      box.readOnly = true;
      box.rows = 4;
      box.setAttribute('aria-label', `Transaction ${i + 1} XDR`);
      const copy = el('button', 'Copy XDR') as HTMLButtonElement;
      copy.type = 'button';
      copy.addEventListener('click', () => {
        void navigator.clipboard.writeText(chunk.xdr).then(() => (copy.textContent = 'Copied'));
      });
      item.append(
        el('div', `${chunk.operations} operations, sequence ${chunk.sequence}, hash ${chunk.hash}`, 'fine'),
        box,
        copy,
      );
      return item;
    }),
  );
});
$('all').addEventListener('click', () => download('batch-room-transactions.json', 'application/json', built));
$('valid').addEventListener('change', clearExport);

fetch('sample.json')
  .then(r => (r.ok ? (r.json() as Promise<Sample>) : undefined))
  .then(value => {
    if (!value) return;
    sample = value;
    sampleButton.disabled = recordedButton.disabled = false;
  })
  .catch(() => {});
