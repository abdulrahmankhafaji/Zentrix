// Database-dialect helpers.
//
// The project ships two Prisma schemas: SQLite for the local/dev runtime and
// PostgreSQL for production. SQLite's `contains` is case-insensitive by default
// while PostgreSQL's is case-sensitive, so every user-facing search must pass
// through ciContains()/ciEquals() to behave the same on both.
export function isPostgres(): boolean {
  return (process.env.DATABASE_URL || '').startsWith('postgres');
}

type StringFilter = { contains: string; mode?: 'insensitive' };

export function ciContains(value: string): StringFilter {
  const trimmed = value.trim();
  return isPostgres() ? { contains: trimmed, mode: 'insensitive' } : { contains: trimmed };
}

export function ciEquals(value: string): StringFilter {
  const trimmed = value.trim();
  return isPostgres() ? { contains: trimmed, mode: 'insensitive' } : { contains: trimmed };
}

// Postgres needs an explicit case-insensitive comparison for unique-ish lookups
// (e.g. "does this email already exist in this organization?").
export function normalizeEmail(email: string): string {
  return (email || '').trim().toLowerCase();
}
