import { closeSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { record } from '../src/inputs.ts';

const NAME = /^[a-z0-9-]+\.json$/;
const posix = process.platform !== 'win32';

/** Creates a record that can never be overwritten ('wx'), and syncs it to disk before returning. */
export function reserve(root: string, name: string, payload: string): void {
  if (!NAME.test(name)) throw new Error('invalid record name');
  mkdirSync(root, { recursive: true, mode: 0o700 });
  const fd = openSync(join(root, name), 'wx', 0o600);
  try {
    writeFileSync(fd, payload);
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
  // Windows cannot fsync a directory handle.
  if (posix) {
    const dir = openSync(root, 'r');
    try {
      fsyncSync(dir);
    } finally {
      closeSync(dir);
    }
  }
}

export function readRecord(root: string, name: string): Record<string, unknown> {
  if (!NAME.test(name)) throw new Error('invalid record name');
  return record(JSON.parse(readFileSync(join(root, name), 'utf8')));
}

export function claimed(root: string, label: string): boolean {
  return existsSync(join(root, label + '.json'));
}

export function claim(root: string, label: string, id: string): void {
  if (!/^[a-z0-9-]+$/.test(label) || !/^([0-9a-f]{64}|G[A-Z2-7]{55})$/.test(id))
    throw new Error('invalid public claim');
  reserve(root, label + '.json', JSON.stringify({ id, attemptClaimed: true }) + '\n');
}

/**
 * Runs a network write at most once. The claim is written first, so a timeout, crash or unknown
 * response can only be followed by reads, never by a second send.
 */
export async function once(root: string, label: string, id: string, action: () => Promise<unknown>): Promise<void> {
  claim(root, label, id);
  await action();
}
