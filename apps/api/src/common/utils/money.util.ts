// Money handling helpers.
//
// The development runtime uses SQLite, where Prisma has no Decimal type, so the
// dev schema declares money columns as Float. The PostgreSQL production schema
// declares them as Decimal(14,2). Code therefore never does raw arithmetic on a
// money value: it goes through toNum() (works for number and Prisma.Decimal) and
// writes through round2() so both runtimes agree on two decimal places.
export function toNum(value: unknown): number {
  if (value === null || value === undefined) return 0;
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  if (typeof value === 'string') {
    const n = Number(value);
    return Number.isFinite(n) ? n : 0;
  }
  // Prisma.Decimal exposes toNumber(); anything else falls back to Number().
  const maybe = value as { toNumber?: () => number };
  if (typeof maybe.toNumber === 'function') {
    const n = maybe.toNumber();
    return Number.isFinite(n) ? n : 0;
  }
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

export function round2(value: unknown): number {
  return Math.round((toNum(value) + Number.EPSILON) * 100) / 100;
}

export function sumMoney(values: Array<unknown>): number {
  return round2(values.reduce<number>((acc, v) => acc + toNum(v), 0));
}
