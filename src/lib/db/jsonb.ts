// Some jsonb columns were written double-encoded early on: a JSON string
// holding JSON rather than a real array. Both shapes are still in the wild,
// so every read goes through here.
export function parseJsonb<T>(value: unknown, fallback: T): T {
  if (value === null || value === undefined) return fallback;
  if (typeof value !== "string") return value as T;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}
