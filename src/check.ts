/** One entry point shared by the web page, the command line and the fixture. */
import { parseBatch } from './csv.ts';
import type { Parsed } from './csv.ts';
import { observe } from './horizon.ts';
import type { Get, Observation } from './horizon.ts';
import { preflight } from './preflight.ts';
import type { Report } from './preflight.ts';

export const FEE_PER_OP = 1000n;

export type Request = {
  sender: string;
  csv: string;
  defaultAsset?: string;
  createMissing?: boolean;
  feePerOp?: bigint;
};

export type Checked = { parsed: Parsed; observed: Observation; report: Report };

export function evaluate(parsed: Parsed, observed: Observation, request: Request): Report {
  return preflight(parsed.rows, observed.sender, observed.accounts, {
    baseReserve: observed.baseReserve,
    feePerOp: request.feePerOp ?? FEE_PER_OP,
    createMissing: request.createMissing ?? false,
  });
}

export async function check(get: Get, request: Request, progress?: (done: number, total: number) => void) {
  const parsed = parseBatch(request.csv, request.defaultAsset);
  const sender = request.sender.trim();
  if (!/^G[A-Z2-7]{55}$/.test(sender)) throw new Error('The sending account must be a G... address.');
  const observed = await observe(get, sender, parsed.rows, progress);
  return { parsed, observed, report: evaluate(parsed, observed, request) } satisfies Checked;
}
