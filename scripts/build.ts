/** Builds the static site into dist/. Any static host can serve that folder. */
import { build } from 'esbuild';
import { copyFileSync, mkdirSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';

export async function buildSite(sample = 'web/sample.json') {
  rmSync('dist', { recursive: true, force: true });
  mkdirSync('dist');
  await build({
    entryPoints: ['web/app.ts'],
    bundle: true,
    format: 'esm',
    platform: 'browser',
    target: 'es2022',
    minify: true,
    legalComments: 'linked',
    outfile: 'dist/app.js',
  });
  copyFileSync('web/index.html', 'dist/index.html');
  copyFileSync('web/style.css', 'dist/style.css');
  copyFileSync(resolve(sample), 'dist/sample.json');
}

if (process.argv[1]?.endsWith('build.ts')) await buildSite();
