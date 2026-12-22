const by = id => document.getElementById(id);
const form = by('batch'),
  state = by('state'),
  rows = by('rows'),
  table = by('table');
const source = by('source'),
  facts = by('facts'),
  scope = by('scope'),
  proof = by('proof');
const recipient = by('recipient'),
  issuer = by('issuer'),
  code = by('code'),
  text = by('text'),
  check = by('check'),
  demo = by('demo'),
  used = by('used'),
  file = by('file');
const setup = by('setup');
let generation = 0,
  expiryTimer = 0,
  example = null,
  controller;
const textAt = (node, value = '') => {
  node.textContent = value;
};
function clear(message, style = '') {
  rows.replaceChildren();
  proof.replaceChildren();
  setup.replaceChildren();
  table.hidden = true;
  for (const el of [source, facts, scope]) textAt(el);
  state.className = style;
  textAt(state, message);
}
function invalidate(message = 'Values changed. Check again.') {
  generation++;
  controller?.abort();
  clearTimeout(expiryTimer);
  clear(message);
}
form.addEventListener('input', () => invalidate());
file.addEventListener('change', async () => {
  invalidate();
  const n = generation,
    f = file.files?.[0];
  if (!f) return;
  if (f.size > 16384) {
    clear('File exceeds 16 KiB.', 'error');
    return;
  }
  try {
    const value = new TextDecoder('utf-8', { fatal: true }).decode(await f.arrayBuffer());
    if (n === generation) text.value = value;
  } catch {
    if (n === generation) clear('Cannot read the file as UTF-8.', 'error');
  }
});
fetch('/api/demo')
  .then(r => (r.ok ? r.json() : null))
  .then(x => {
    if (x) {
      example = x;
      demo.disabled = false;
      used.disabled = !x.partlyUsed;
    }
  })
  .catch(() => {});
function load(account, grants, message) {
  invalidate(message);
  recipient.value = account;
  issuer.value = example.issuer;
  code.value = example.code;
  text.value = ['grant_id,amount', ...grants].join('\n');
}
demo.addEventListener('click', () => {
  if (example)
    load(
      example.recipient,
      ['Grant-01,60', 'Grant-02,50'],
      'Example loaded. Each grant alone is below the limit of 100.',
    );
});
used.addEventListener('click', () => {
  if (example?.partlyUsed)
    load(
      example.partlyUsed,
      ['Grant-01,25', 'Grant-02,25', 'Grant-03,20'],
      'Example loaded. The grants total 70, below the limit of 100.',
    );
});
function showLink(container, description, url, pattern) {
  const u = new URL(url);
  if (u.origin !== 'https://horizon-testnet.stellar.org' || !pattern.test(u.pathname) || u.search || u.hash) return;
  const a = document.createElement('a');
  a.textContent = description;
  a.href = u.href;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  container.append(a, ' ');
}
async function run(mode) {
  invalidate(mode === 'live' ? 'Reading Testnet…' : 'Opening saved observation…');
  const n = generation;
  controller = new AbortController();
  try {
    const reply = await fetch('/api/check', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        recipient: recipient.value,
        issuer: issuer.value,
        code: code.value,
        text: text.value,
        mode,
      }),
    });
    const x = await reply.json();
    if (n !== generation) return;
    if (!reply.ok) {
      clear('No check result: ' + x.reason + '.', 'error');
      return;
    }
    if (x.mode === 'live' && (!Number.isFinite(x.expiresAt) || Date.now() > x.expiresAt)) {
      clear('Live observation expired. Check again.', 'error');
      return;
    }
    const prefix = x.mode === 'live' ? 'Live Testnet observation' : 'Saved Testnet observation (not current)';
    const r = x.report;
    textAt(
      state,
      prefix + ' · ' + (r.status === 'fits' ? 'Fits observed room' : r.firstOver + ' is ' + r.excess + ' over'),
    );
    state.className = r.status === 'over' ? 'over' : '';
    textAt(scope, 'Recipient ' + x.id.recipient + ' · Asset ' + x.id.code + ' · Issuer ' + x.id.issuer);
    textAt(source, 'Horizon Testnet · ledger ' + x.ledger + ' · closed ' + x.closedAt + ' · observed ' + x.observedAt);
    textAt(
      facts,
      'Room ' + r.room + ' = limit ' + r.limit + ' − balance ' + r.balance + ' − buying liabilities ' + r.buying,
    );
    for (const row of r.rows) {
      const tr = document.createElement('tr');
      for (const f of [row.id, row.amount, row.status === 'over' ? row.excess + ' over' : row.status]) {
        const td = document.createElement('td');
        td.textContent = f;
        tr.append(td);
      }
      if (row.status === 'over') tr.className = 'over';
      rows.append(tr);
    }
    table.hidden = false;
    if (x.proof) {
      proof.append('Original project creation (historical): ');
      showLink(proof, 'Transaction', x.proof.transaction, /^\/transactions\/[0-9a-f]{64}$/);
      showLink(proof, 'Operation', x.proof.operation, /^\/operations\/\d+$/);
      showLink(proof, 'Operation effects', x.proof.effects, /^\/operations\/\d+\/effects$/);
      proof.append('creation effect record ' + x.proof.effectRecordId);
    }
    if (x.setup) {
      setup.append('How this line got its balance and open offer: ');
      showLink(setup, 'Transaction', x.setup, /^\/transactions\/[0-9a-f]{64}$/);
    }
    if (x.rejected) {
      setup.append('· Grants of 25, 25 and 20 actually sent, and rejected with line full: ');
      showLink(setup, 'Failed transaction', x.rejected, /^\/transactions\/[0-9a-f]{64}$/);
    }
    if (x.mode === 'live')
      expiryTimer = setTimeout(
        () => {
          if (n === generation) clear('Live observation expired. Check again.', 'error');
        },
        Math.max(0, x.expiresAt - Date.now() + 1),
      );
  } catch {
    if (n === generation) clear('No check result: source unavailable. Retry explicitly.', 'error');
  }
}
form.addEventListener('submit', e => {
  e.preventDefault();
  void run('live');
});
by('saved').addEventListener('click', () => {
  if (form.reportValidity()) void run('saved');
});
