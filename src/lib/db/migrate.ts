import { readFileSync } from "node:fs";
import { join } from "node:path";
import { db } from "./client";

export async function migrate() {
  const schema = readFileSync(join(process.cwd(), "src/lib/db/schema.sql"), "utf8");
  await db().unsafe(schema);
}

if (process.argv[1]?.endsWith("migrate.ts")) {
  migrate()
    .then(() => {
      console.log("migrated");
      process.exit(0);
    })
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}
