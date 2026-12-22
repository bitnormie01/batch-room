/** `npm start [sample.json]`: builds the static site and serves it on loopback only. */
import { createServer } from 'node:http';
import type { Server } from 'node:http';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { buildSite } from './build.ts';

const FILES: Record<string, [string, string]> = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/style.css': ['style.css', 'text/css; charset=utf-8'],
  '/sample.json': ['sample.json', 'application/json'],
};

export function serve(port: number): Promise<Server> {
  const server = createServer((request, response) => {
    const file = FILES[(request.url ?? '').split('?')[0]];
    if (!file) {
      response.writeHead(404).end();
      return;
    }
    response.writeHead(200, { 'content-type': file[1], 'x-content-type-options': 'nosniff' });
    response.end(readFileSync('dist/' + file[0]));
  });
  return new Promise((done, failed) => server.once('error', failed).listen(port, '127.0.0.1', () => done(server)));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await buildSite(process.argv[2]);
  const port = Number(process.env.PORT || 4173);
  await serve(port);
  console.log(`Batch Room: http://127.0.0.1:${port}`);
}
