import { createServer } from 'node:http';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { batch, identity, record, units } from './inputs.ts';
import { evaluate } from './capacity.ts';
import { endpoint, observation, ORIGIN } from './horizon.ts';
import { partlyUsed, saved } from './evidence.ts';
import type { Identity } from './inputs.ts';
import type { Evidence } from './evidence.ts';
const RECORDED = new URL('../evidence/testnet.json', import.meta.url);
function archive(path: URL | string = RECORDED): unknown {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return null;
  }
}
function matched(a: Identity, b: Identity): boolean {
  return a.recipient === b.recipient && a.issuer === b.issuer && a.code === b.code && a.assetType === b.assetType;
}
function display(e: Evidence) {
  return {
    transaction: ORIGIN + '/transactions/' + e.hash,
    operation: ORIGIN + '/operations/' + e.op,
    effects: ORIGIN + '/operations/' + e.op + '/effects',
    effectRecordId: e.effect,
    transactionLedger: e.txLedger,
  };
}
async function json(req: IncomingMessage): Promise<unknown> {
  if (req.headers['content-type'] !== 'application/json') throw new Error('invalid content type');
  let n = 0;
  const list: Buffer[] = [];
  for await (const c of req as AsyncIterable<Buffer>) {
    n += c.length;
    if (n > 65536) throw new Error('invalid body size');
    list.push(c);
  }
  return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(list)));
}
function send(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(body));
}
const known = new Set([
  'account not found',
  'trustline absent',
  'trustline not fully authorized',
  'source malformed',
  'source ambiguous',
  'source inconsistent',
  'invalid amount',
  'amount too large',
  'wrong Testnet passphrase',
  'source ledger mismatch',
  'stale or future observation',
  'source unavailable',
]);
export function app(
  readFactory: typeof endpoint = endpoint,
  readArchive: () => unknown = archive,
  clock = Date.now,
): Server {
  return createServer({ requestTimeout: 7000, headersTimeout: 4000 }, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'none';script-src 'self';style-src 'self';connect-src 'self';base-uri 'none';form-action 'self';frame-ancestors 'none'",
    );
    const local = res.socket?.localPort;
    // Loopback names only: a page on another host name cannot reach this server (DNS rebinding).
    const host = String(req.headers.host);
    if (host !== '127.0.0.1:' + local && host !== 'localhost:' + local) {
      send(res, 403, { reason: 'invalid local host' });
      return;
    }
    const assets: Record<string, [string, string]> = {
      '/': ['./index.html', 'text/html'],
      '/app.js': ['./app.js', 'text/javascript'],
      '/style.css': ['./style.css', 'text/css'],
    };
    if (req.method === 'GET' && req.url === '/favicon.ico') {
      res.writeHead(204);
      res.end();
      return;
    }
    if (req.method === 'GET' && Object.hasOwn(assets, req.url ?? '')) {
      const [name, type] = assets[req.url!];
      try {
        const bytes = readFileSync(new URL('../web/' + name, import.meta.url));
        res.writeHead(200, { 'Content-Type': type + '; charset=utf-8' });
        res.end(bytes);
      } catch {
        send(res, 503, { reason: 'local interface unavailable' });
      }
      return;
    }
    let prior: Evidence | undefined, second: ReturnType<typeof partlyUsed>;
    try {
      const raw = readArchive();
      prior = saved(raw);
      second = partlyUsed(raw);
    } catch {
      /* archive unavailable, never substituted */
    }
    if (req.method === 'GET' && req.url === '/api/demo') {
      send(
        res,
        200,
        prior
          ? { recipient: prior.recipient, issuer: prior.issuer, code: prior.code, partlyUsed: second?.recipient }
          : null,
      );
      return;
    }
    if (req.method !== 'POST' || req.url !== '/api/check') {
      send(res, 404, { reason: 'not found' });
      return;
    }
    if (req.headers.origin !== 'http://' + host) {
      send(res, 403, { reason: 'invalid origin' });
      return;
    }
    let id, grants, mode;
    try {
      const raw = record(await json(req));
      id = identity(raw);
      grants = batch(raw.text);
      mode = raw.mode;
      if (mode !== 'live' && mode !== 'saved') throw new Error();
    } catch {
      send(res, 400, { reason: 'invalid recipient, asset, or complete grant file' });
      return;
    }
    const proof = prior && matched(prior, id) ? display(prior) : undefined;
    const used = prior && second && matched({ ...prior, recipient: second.recipient }, id) ? second : undefined;
    const setup = used && ORIGIN + '/transactions/' + used.hash;
    const rejected = used?.rejected && ORIGIN + '/transactions/' + used.rejected;
    if (mode === 'saved') {
      if (!prior || !proof) {
        send(res, 404, { reason: 'no matched verified saved observation' });
        return;
      }
      const value = {
        limit: units(prior.limit),
        balance: units(prior.balance),
        buying: units(prior.buying),
        room: units(prior.room),
      };
      send(res, 200, {
        mode,
        id,
        source: ORIGIN,
        ledger: prior.ledger,
        closedAt: prior.closedAt,
        observedAt: prior.observedAt,
        report: evaluate(grants, value),
        proof,
      });
      return;
    }
    try {
      const obs = await observation(await readFactory(), id, clock);
      if (!obs.value || clock() > obs.expiresAt) throw new Error('stale or future observation');
      send(res, 200, {
        mode,
        id,
        source: ORIGIN,
        ledger: obs.ledger,
        closedAt: obs.closedAt,
        observedAt: obs.observedAt,
        expiresAt: obs.expiresAt,
        report: evaluate(grants, obs.value),
        proof,
        setup,
        rejected,
      });
    } catch (e) {
      const m = e instanceof Error && known.has(e.message) ? e.message : 'source unavailable';
      send(
        res,
        m === 'account not found' || m === 'trustline absent'
          ? 404
          : m === 'trustline not fully authorized'
            ? 422
            : 503,
        { reason: m },
      );
    }
  });
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  // Optional first argument: a different evidence file, such as the one `npm run setup` writes.
  const file = process.argv[2] ?? RECORDED,
    port = Number(process.env.PORT ?? 4173);
  app(endpoint, () => archive(file)).listen(port, '127.0.0.1', () =>
    console.log('Batch Room: http://127.0.0.1:' + port),
  );
}
