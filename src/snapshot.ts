/** A recorded observation as JSON, so the sample keeps working offline and after a Testnet reset. */
import type { Observation } from './horizon.ts';

export function toJson(value: Observation): string {
  return JSON.stringify(
    value,
    (_, v: unknown) => (typeof v === 'bigint' ? { $big: v.toString() } : v instanceof Map ? { $map: [...v] } : v),
    1,
  );
}

export function fromJson(text: string): Observation {
  return JSON.parse(text, (_, v: unknown) => {
    const o = v as { $big?: string; $map?: [string, unknown][] } | null;
    if (o && typeof o === 'object' && o.$big !== undefined) return BigInt(o.$big);
    if (o && typeof o === 'object' && o.$map !== undefined) return new Map(o.$map);
    return v;
  }) as Observation;
}
