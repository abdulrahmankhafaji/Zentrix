/**
 * Rate limits are read from the environment so a deployment (or the test runner)
 * can tune them without editing code. Defaults are the production values.
 */
export function throttleLimit(envKey: string, fallback: number): number {
  const raw = Number(process.env[envKey]);
  return Number.isFinite(raw) && raw > 0 ? raw : fallback;
}

export function throttleTtl(envKey: string, fallbackMs: number): number {
  const raw = Number(process.env[envKey]);
  return Number.isFinite(raw) && raw > 0 ? raw : fallbackMs;
}
