/**
 * Drives the built static page in an installed Chrome (or set BROWSER_CHANNEL=msedge).
 * Horizon is intercepted and answered from the recorded sample, so this runs offline.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { Server } from 'node:http';
import { after, before, test } from 'node:test';
import { chromium } from 'playwright-core';
import type { Browser, Page } from 'playwright-core';
import { buildSite } from '../scripts/build.ts';
import { serve } from '../scripts/serve.ts';
import { HORIZON } from '../src/horizon.ts';
import { fakeHorizon, sample } from './fake.ts';

let server: Server;
let browser: Browser;
let url: string;
let online = true;
const errors: string[] = [];

before(async () => {
  await buildSite();
  server = await serve(0);
  url = `http://127.0.0.1:${(server.address() as { port: number }).port}/`;
  browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'chrome' });
});
after(async () => {
  await browser?.close();
  server?.close();
});

async function open(): Promise<Page> {
  const page = await browser.newPage({ acceptDownloads: true });
  page.on('pageerror', e => errors.push(e.message));
  await page.route(HORIZON + '/**', async route => {
    if (!online) return route.abort();
    const { pathname, search } = new URL(route.request().url());
    const reply = await fakeHorizon(pathname + search);
    await route.fulfill({
      status: reply.status,
      contentType: 'application/json',
      headers: { 'access-control-allow-origin': '*' },
      body: JSON.stringify(reply.body),
    });
  });
  await page.goto(url);
  return page;
}
const text = async (page: Page, selector: string) => (await page.locator(selector).textContent()) ?? '';

test('one click checks the sample, explains blocked rows and exports the rest', async () => {
  const page = await open();
  await page.getByRole('button', { name: 'Run the sample (live Testnet)' }).click();
  await page.locator('#verdict').waitFor();
  assert.equal(await text(page, '#verdict'), '11 of 17 rows would not go through. 6 are ready.');
  assert.match(await text(page, '#rows tbody tr:nth-child(4)'), /op_line_full.*Fix:/);

  await page.getByLabel('Show blocked rows only').check();
  assert.equal(await page.locator('#rows tbody tr:visible').count(), 11);

  await page.getByLabel(/Create missing accounts/).check();
  assert.equal(await text(page, '#verdict'), '10 of 17 rows would not go through. 7 are ready.');

  const report = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download report (CSV)' }).click();
  assert.match(readFileSync(await (await report).path(), 'utf8'), /^line,id,destination,amount/);

  await page.getByRole('button', { name: 'Build unsigned XDR' }).click();
  assert.equal(await page.locator('#chunks li').count(), 1);
  assert.match(await text(page, '#export-note'), /7 operations\. Unsigned/);
  const all = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download all (.json)' }).click();
  assert.equal(JSON.parse(readFileSync(await (await all).path(), 'utf8')).transactions[0].operations, 7);
  await page.setViewportSize({ width: 390, height: 800 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);
  await page.close();
});

test('a pasted or loaded file is checked, and any edit discards the old verdict', async () => {
  const page = await open();
  const [header, first] = sample.csv.split('\n');
  await page.getByLabel('Sending account').fill(sample.sender);
  await page.getByLabel('CSV file').setInputFiles({
    name: 'list.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(header + '\n' + first),
  });
  await page.getByRole('button', { name: 'Check the whole list' }).click();
  await page.locator('#verdict').waitFor();
  assert.equal(await text(page, '#verdict'), 'The 1 row is ready.');
  await page.getByLabel('Or paste it').fill('id,destination,amount\nx,y,1');
  assert.equal(await page.locator('#result').isVisible(), false);
  await page.getByLabel('Or paste it').fill('nothing');
  await page.getByRole('button', { name: 'Check the whole list' }).click();
  await page.locator('#status.error').waitFor();
  assert.match(await text(page, '#status'), /destination/);
  await page.close();
});

test('the recorded sample works with Horizon unreachable and cannot be exported', async () => {
  online = false;
  const page = await open();
  await page.getByRole('button', { name: 'Run the recorded sample (no network)' }).click();
  assert.match(await text(page, '#source'), /RECORDED on .* not current/);
  assert.match(await text(page, '#verdict'), /11 of 17/);
  assert.equal(await page.locator('#build').isDisabled(), true);
  await page.getByRole('button', { name: 'Run the sample (live Testnet)' }).click();
  await page.locator('#status.error').waitFor();
  assert.match(await text(page, '#status'), /Cannot reach Horizon/);
  assert.equal(await page.locator('#result').isVisible(), false);
  online = true;
  await page.close();
  assert.deepEqual(errors, []);
});
