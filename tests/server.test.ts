import assert from 'node:assert/strict';
import { once } from 'node:events';
import { get } from 'node:http';
import test from 'node:test';
import { StrKey } from '@stellar/stellar-sdk';
import { app } from '../src/server.ts';
import { identity } from '../src/inputs.ts';
import type { Read } from '../src/horizon.ts';
const addr = (n: number) => StrKey.encodeEd25519PublicKey(new Uint8Array(32).fill(n));
const id = identity({ recipient: addr(1), issuer: addr(2), code: 'BR' });
const t = '2026-12-21T18:00:00.000Z',
  txt = 'grant_id,amount\nA,60\nB,50';
test('local check validates before read, stable result and real outage never promotes saved data', async () => {
  let reads = 0,
    fail = false;
  const read: Read = async p => {
    if (fail) throw new Error('source unavailable');
    return {
      ledger: '8',
      body:
        p === '/ledgers/8'
          ? { sequence: 8, closed_at: t }
          : {
              id: id.recipient,
              account_id: id.recipient,
              balances: [
                {
                  asset_type: id.assetType,
                  asset_code: id.code,
                  asset_issuer: id.issuer,
                  balance: '0',
                  buying_liabilities: '0',
                  limit: '100',
                  is_authorized: true,
                },
              ],
            },
    };
  };
  const proof = {
    ...id,
    hash: 'a'.repeat(64),
    op: '120192477935251457',
    effect: '0120192477935251457-0000000001',
    ledger: 8,
    txLedger: 7,
    closedAt: t,
    observedAt: t,
    limit: '100',
    room: '100',
    balance: '0',
    buying: '0',
  };
  const s = app(
    async () => {
      reads++;
      return read;
    },
    () => proof,
    () => Date.parse(t),
  );
  s.listen(0, '127.0.0.1');
  await once(s, 'listening');
  const local = s.address();
  if (!local || typeof local === 'string') throw new Error('unbound');
  const url = 'http://127.0.0.1:' + local.port;
  // fetch() does not allow a custom Host header, so use http.get for the host check.
  const statusFor = (host: string) =>
    new Promise<number | undefined>(done => {
      get(url + '/', { headers: { host } }, res => done(res.resume().statusCode));
    });
  const post = (text: string, mode: string, origin = url) =>
    fetch(url + '/api/check', {
      method: 'POST',
      headers: { origin, 'content-type': 'application/json' },
      body: JSON.stringify({ ...id, text, mode }),
    });
  try {
    assert.equal((await post(txt, 'live', 'http://elsewhere.invalid')).status, 403);
    assert.equal(await statusFor('localhost:' + local.port), 200);
    assert.equal(await statusFor('attacker.example:' + local.port), 403);
    assert.equal((await post(txt + '\nC,', 'live')).status, 400);
    assert.equal(reads, 0);
    const ok = await (await post(txt, 'live')).json();
    assert.equal(ok.mode, 'live');
    assert.equal(ok.report.excess, '10.0000000');
    assert.equal(ok.proof.effectRecordId, proof.effect);
    fail = true;
    assert.equal((await post(txt, 'live')).status, 503);
    const prior = await (await post(txt, 'saved')).json();
    assert.equal(prior.mode, 'saved');
    assert.equal(prior.expiresAt, undefined);
    assert.equal((await fetch(url + '/anything')).status, 404);
  } finally {
    s.close();
  }
});
