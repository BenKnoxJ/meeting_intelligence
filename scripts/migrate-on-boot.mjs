// Applies schema.sql on container start using the postgres driver that the
// standalone build already ships. Idempotent: the schema is all IF NOT EXISTS.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const postgres = require("postgres");

const sql = postgres(process.env.DATABASE_URL);
try {
  await sql.unsafe(readFileSync(new URL("./schema.sql", import.meta.url), "utf8"));
  console.log("schema applied");
} finally {
  await sql.end();
}
