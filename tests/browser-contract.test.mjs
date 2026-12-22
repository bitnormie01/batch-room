import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
test('local browser contract has unique controls, checked expiration and explicit saved label', () => {
  const page = readFileSync('web/index.html', 'utf8'),
    ui = readFileSync('web/app.js', 'utf8');
  const ids = [...page.matchAll(/id="([^"]+)"/g)].map(m => m[1]);
  assert.equal(new Set(ids).size, ids.length);
  for (const m of ui.matchAll(/\bby\('([^']+)'\)/g)) assert.ok(ids.includes(m[1]), m[1]);
  assert.match(ui, /Saved Testnet observation \(not current\)/);
  assert.match(ui, /n !== generation/);
  assert.match(ui, /Live observation expired/);
  assert.ok(
    !/innerHTML|localStorage|WebSocket|https?:\/\/(?!horizon-testnet)/.test(ui.replace('const u = new URL(url);', '')),
  );
  assert.match(page, /does\s+not\s+predict\s+whether\s+a\s+payment\s+settles/);
});
import { runInNewContext } from 'node:vm';
function harness() {
  const handlers = new Map(),
    elements = new Map(),
    pending = [],
    timers = new Map();
  let clock = 0,
    next = 0;
  function el() {
    const obj = {
      hidden: false,
      textContent: '',
      value: '',
      className: '',
      children: [],
      append(...p) {
        this.children.push(...p);
      },
      replaceChildren() {
        this.children = [];
        this.textContent = '';
      },
      reportValidity() {
        return true;
      },
      addEventListener(type, callback) {
        handlers.set(this.getId + ':' + type, callback);
      },
    };
    return obj;
  }
  const by = id => {
    if (!elements.has(id)) {
      const e = el();
      e.getId = id;
      elements.set(id, e);
    }
    return elements.get(id);
  };
  const request = () => {
    const state = Promise.withResolvers();
    pending.push(state);
    return state.promise;
  };
  const events = (id, type) => handlers.get(id + ':' + type)({ preventDefault() {} });
  runInNewContext(readFileSync('web/app.js', 'utf8'), {
    document: { getElementById: by, createElement: el },
    fetch: path => (path === '/api/demo' ? Promise.resolve({ ok: true, json: async () => null }) : request()),
    AbortController,
    URL,
    Date: { now: () => clock },
    setTimeout(fn, delay) {
      const n = ++next;
      timers.set(n, { fn, end: clock + delay });
      return n;
    },
    clearTimeout(n) {
      timers.delete(n);
    },
  });
  const flush = () => new Promise(resolve => setImmediate(resolve));
  async function deliver(n, rows, expiresAt = 90000) {
    pending[n].resolve({
      ok: true,
      json: async () => ({
        mode: 'live',
        expiresAt,
        source: 'Horizon test double',
        ledger: 11,
        closedAt: 'close',
        observedAt: 'seen',
        id: { recipient: 'example recipient', issuer: 'example issuer', code: 'ROOM' },
        report: {
          status: rows === 'over' ? 'over' : 'fits',
          firstOver: 'Grant-02',
          excess: '10.0000000',
          limit: '100.0000000',
          room: '100.0000000',
          rows: [],
        },
      }),
    });
    await flush();
  }
  function tick(newTime) {
    clock = newTime;
    for (const [id, job] of timers)
      if (job.end <= clock) {
        timers.delete(id);
        job.fn();
      }
  }
  return { by, events, deliver, tick };
}
test('older actual UI response cannot restore a positive verdict after edited inputs/new check', async () => {
  const u = harness();
  u.by('text').value = 'grant_id,amount\nA,60\nB,40';
  u.events('batch', 'submit');
  u.by('text').value = 'grant_id,amount\nA,60\nB,50';
  u.events('batch', 'input');
  assert.equal(u.by('state').textContent, 'Values changed. Check again.');
  u.events('batch', 'submit');
  await u.deliver(1, 'over');
  assert.match(u.by('state').textContent, /Grant-02 is 10\.0000000 over/);
  // The offline transport deliberately returns the aborted old response anyway.
  await u.deliver(0, 'fits');
  assert.match(u.by('state').textContent, /Grant-02 is 10\.0000000 over/);
  assert.doesNotMatch(u.by('state').textContent, /Fits observed room/);
});
test('already displayed positive verdict expires across exact age boundary; delayed expired response never renders', async () => {
  const u = harness();
  u.events('batch', 'submit');
  await u.deliver(0, 'fits');
  assert.match(u.by('state').textContent, /Fits observed room/);
  u.tick(90000);
  assert.match(u.by('state').textContent, /Fits observed room/);
  u.tick(90001);
  assert.match(u.by('state').textContent, /expired/);
  assert.equal(u.by('facts').textContent, '');
  assert.equal(u.by('table').hidden, true);
  u.events('batch', 'submit');
  await u.deliver(1, 'fits');
  assert.match(u.by('state').textContent, /expired/);
  assert.doesNotMatch(u.by('state').textContent, /Fits observed room/);
});
