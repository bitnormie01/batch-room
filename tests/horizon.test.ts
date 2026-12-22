import assert from 'node:assert/strict';
import test from 'node:test';
import { AccountMissing, endpoint, observation, ORIGIN, PASSPHRASE } from '../src/horizon.ts';
import { identity } from '../src/inputs.ts';
import { StrKey } from '@stellar/stellar-sdk';
const addr = (x: number) => StrKey.encodeEd25519PublicKey(new Uint8Array(32).fill(x));
const id = identity({ recipient: addr(4), issuer: addr(5), code: 'BR' });
const t = new Date('2026-12-21T18:00:00.000Z');
const json = (o: unknown, s = 200, h: Record<string, string> = {}) =>
  new Response(JSON.stringify(o), { status: s, headers: { 'content-type': 'application/hal+json', ...h } });
function mock(
  c: {
    pin?: string;
    seq?: number;
    status?: number;
    problem?: unknown;
    problemType?: string;
    root?: string;
    created?: string;
    bad?: boolean;
    throw?: boolean;
  } = {},
) {
  let signal: AbortSignal | null | undefined;
  return (async (url: URL | Request | string, opts?: RequestInit) => {
    assert.match(String(url), new RegExp('^' + ORIGIN + '/'));
    assert.equal(opts?.method, 'GET');
    assert.equal(opts?.redirect, 'error');
    if (signal) assert.equal(opts?.signal, signal);
    else signal = opts?.signal;
    if (String(url) === ORIGIN + '/') return json({ network_passphrase: c.root ?? PASSPHRASE });
    if (c.throw) throw new Error('connection dropped');
    if (String(url).includes('/ledgers/'))
      return json({ sequence: c.seq ?? 12, closed_at: c.created ?? t.toISOString() });
    if (c.status) return json(c.problem ?? {}, c.status, c.problemType ? { 'content-type': c.problemType } : {});
    if (c.bad) return new Response('{', { headers: { 'content-type': 'application/json' } });
    return json(
      {
        id: id.recipient,
        account_id: id.recipient,
        balances: [
          {
            asset_type: id.assetType,
            asset_code: id.code,
            asset_issuer: id.issuer,
            balance: '0',
            limit: '100',
            buying_liabilities: '0',
            is_authorized: true,
          },
        ],
      },
      200,
      { 'Latest-Ledger': c.pin ?? '12' },
    );
  }) as typeof fetch;
}
test('coherent paired ledger, inclusive freshness, and source failures', async () => {
  for (const age of [-15000, 90000])
    assert.equal((await observation(await endpoint(mock()), id, () => +t + age)).ledger, 12);
  for (const age of [-15001, 90001])
    await assert.rejects(
      observation(await endpoint(mock()), id, () => +t + age),
      /stale/,
    );
  for (const c of [
    { pin: '' },
    { seq: 13 },
    { status: 404 },
    { status: 429 },
    { bad: true },
    { throw: true },
    { created: '2026-02-31T18:00:00Z' },
  ])
    await assert.rejects(observation(await endpoint(mock(c)), id, () => +t));
  await assert.rejects(endpoint(mock({ root: 'different' })), /passphrase/);
  const problem = {
    type: 'https://stellar.org/horizon-errors/not_found',
    title: 'Resource Missing',
    status: 404,
    detail: 'The resource at the url requested was not found.',
  };
  const typed = await endpoint(mock({ status: 404, problem, problemType: 'application/problem+json' }));
  await assert.rejects(
    typed('/accounts/' + id.recipient),
    e => e instanceof AccountMissing && e.account === id.recipient,
  );
  for (const fetcher of [
    mock({ status: 404 }),
    mock({ status: 404, problem, problemType: 'text/html' }),
    mock({
      status: 404,
      problem: { ...problem, type: 'https://stellar.org/horizon-errors/not_implemented' },
      problemType: 'application/problem+json',
    }),
  ]) {
    const unavailable = await endpoint(fetcher);
    await assert.rejects(
      unavailable('/accounts/' + id.recipient),
      e => e instanceof Error && !(e instanceof AccountMissing) && e.message === 'source unavailable',
    );
  }
  await assert.rejects((await endpoint(mock()))('//example.net'), /invalid provider path/);
});
