/** Stellar amounts are signed 64-bit counts of stroops (1 unit = 10,000,000). No floating point anywhere. */
export const ONE = 10_000_000n;
export const MAX = 9_223_372_036_854_775_807n;

export function parseAmount(text: string): bigint | null {
  if (!/^(\d{1,12}(\.\d{0,7})?|\.\d{1,7})$/.test(text)) return null;
  const [whole, fraction = ''] = text.split('.');
  const stroops = BigInt(whole || '0') * ONE + BigInt(fraction.padEnd(7, '0'));
  return stroops <= MAX ? stroops : null;
}

export function formatAmount(stroops: bigint): string {
  const sign = stroops < 0n ? '-' : '';
  const n = stroops < 0n ? -stroops : stroops;
  const fraction = (n % ONE).toString().padStart(7, '0').replace(/0+$/, '');
  return sign + (n / ONE).toString() + (fraction ? '.' + fraction : '');
}
