import postgres from "postgres";

const DEFAULT_URL =
  "postgres://meeting_intelligence:meeting_intelligence@localhost:5432/meeting_intelligence";

let instance: ReturnType<typeof postgres> | null = null;

export function db() {
  if (!instance) {
    instance = postgres(process.env.DATABASE_URL ?? DEFAULT_URL, {
      onnotice: () => {},
    });
  }
  return instance;
}
