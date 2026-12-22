import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { StrKey } from '@stellar/stellar-sdk';
import { AccountMissing, endpoint, ORIGIN, PASSPHRASE } from '../src/horizon.ts';
import type { Read } from '../src/horizon.ts';
import { attemptFunding, originalFunding, reconcileCreation, submitOnce } from '../scripts/funding.ts';
const addr = (v: number) => StrKey.encodeEd25519PublicKey(new Uint8Array(32).fill(v));
const hash = 'a'.repeat(64),
  other = 'b'.repeat(64);
const temp = () => realpathSync(mkdtempSync(join(tmpdir(), 'batch-room-offline-')));
for (const role of ['issuer', 'receiver'] as const) {
  test(role + ': authoritative missing only; pending response and restart cannot repeat the faucet', async () => {
    const account = addr(role === 'issuer' ? 17 : 18);
    const valid: Read = async path => {
      assert.equal(path, '/accounts/' + account);
      throw new AccountMissing(account);
    };
    const pending: Read = async () => {
      throw new Error('source unavailable');
    };
    const unstructured = await endpoint((async (url: URL | Request | string) => {
      if (String(url) === ORIGIN + '/')
        return new Response(JSON.stringify({ network_passphrase: PASSPHRASE }), {
          headers: { 'content-type': 'application/json' },
        });
      assert.equal(String(url), ORIGIN + '/accounts/' + account);
      return new Response('<h1>Proxy did not route the request</h1>', {
        status: 404,
        headers: { 'content-type': 'text/html' },
      });
    }) as typeof fetch);
    const otherMissing: Read = async () => {
      throw new AccountMissing(addr(19));
    };
    for (const pre of [pending, unstructured, otherMissing, async () => ({ body: {}, ledger: '8' })]) {
      const root = temp();
      let requests = 0;
      try {
        await assert.rejects(
          attemptFunding(root, role, account, pre, async () => {
            requests++;
          }),
        );
        await assert.rejects(
          attemptFunding(root, role, account, valid, async () => {
            requests++;
          }),
          /EEXIST/,
        );
        assert.equal(requests, 0);
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    }
    const root = temp();
    let requests = 0;
    try {
      await assert.rejects(
        attemptFunding(root, role, account, valid, async () => {
          requests++;
          throw new Error('pending timeout');
        }),
        /pending/,
      );
      const restarted = realpathSync(root);
      const absentReceipt: Read = async () => {
        throw new AccountMissing(account);
      };
      await assert.rejects(originalFunding(absentReceipt, account, null), /setup response unknown/);
      await assert.rejects(
        originalFunding(
          async () => {
            throw new Error('404 pending');
          },
          account,
          { account, hash },
        ),
        /404 pending/,
      );
      await assert.rejects(
        attemptFunding(restarted, role, account, valid, async () => {
          requests++;
        }),
        /EEXIST/,
      );
      await assert.rejects(
        attemptFunding(restarted, role, addr(19), valid, async () => {
          requests++;
        }),
        /EEXIST/,
      );
      assert.equal(requests, 1);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
  test(role + ': only native create_account for exact destination in the original receipt', async () => {
    const account = addr(role === 'issuer' ? 17 : 18),
      funder = addr(20);
    const base = '/transactions/' + hash;
    const source =
      (op: Record<string, unknown> = {}, missing = false): Read =>
      async path => {
        if (missing) throw new Error('404 pending');
        if (path === base) return { body: { hash, successful: true, operation_count: 1, ledger: 7 }, ledger: null };
        if (path === base + '/operations')
          return {
            body: {
              _embedded: {
                records: [
                  {
                    id: '120192477935251457',
                    type: 'create_account',
                    transaction_hash: hash,
                    transaction_successful: true,
                    source_account: funder,
                    funder,
                    account,
                    starting_balance: '100',
                    ...op,
                  },
                ],
              },
            },
            ledger: null,
          };
        if (path === '/accounts/' + account)
          return {
            body: { id: account, account_id: account, balances: [{ asset_type: 'native', balance: '100' }] },
            ledger: '8',
          };
        throw new Error('wrong request');
      };
    assert.equal(await originalFunding(source(), account, { account, hash }), hash);
    for (const op of [
      { account: addr(19) },
      { transaction_hash: other },
      { type: 'payment', asset_type: 'credit_alphanum4' },
      { starting_balance: '0' },
      { transaction_successful: false },
    ])
      await assert.rejects(originalFunding(source(op), account, { account, hash }));
    await assert.rejects(originalFunding(source({}, true), account, { account, hash }), /404/);
  });
}
test('original fixture pending/404 on restart is read-only; neither same nor replacement can sign/send', async () => {
  const root = temp();
  let signed = 0,
    sent = 0;
  try {
    await assert.rejects(
      submitOnce(root, hash, async () => {
        signed++;
        sent++;
        throw new Error('pending timeout');
      }),
      /pending/,
    );
    const restarted = realpathSync(root);
    const pendingOriginal: Read = async path => {
      assert.equal(path, '/transactions/' + hash);
      throw new Error('404 pending');
    };
    const intent = {
      recipient: addr(17),
      issuer: addr(18),
      code: 'ROOM',
      assetType: 'credit_alphanum4' as const,
      hash,
      fee: '1000',
      minTime: '1',
      maxTime: '2',
      preLedger: 5,
    };
    let historyRecords = 0,
      reads = 0;
    await assert.rejects(
      reconcileCreation(
        restarted,
        intent,
        async () => async p => {
          reads++;
          return pendingOriginal(p);
        },
        () => {
          historyRecords++;
        },
      ),
      /404/,
    );
    await assert.rejects(
      reconcileCreation(
        restarted,
        { ...intent, hash: other },
        async () => async p => {
          reads++;
          return pendingOriginal(p);
        },
        () => {
          historyRecords++;
        },
      ),
      /unclaimed proof/,
    );
    assert.equal(reads, 1);
    assert.equal(historyRecords, 0);
    for (const id of [hash, other])
      await assert.rejects(
        submitOnce(restarted, id, async () => {
          signed++;
          sent++;
        }),
        /EEXIST/,
      );
    assert.equal(signed, 1);
    assert.equal(sent, 1);
    assert.equal(JSON.parse(readFileSync(join(restarted, 'change-trust.json'), 'utf8')).id, hash);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
