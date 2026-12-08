import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import postgres from "postgres";

const root = process.cwd();
const tag = "0005_count_terms";
const createdAt = 1795758600000;
const file = fs.readFileSync(path.join(root, "drizzle", `${tag}.sql`), "utf8");
const hash = crypto.createHash("sha256").update(file).digest("hex");

function connectionCandidates() {
  const candidates = [];
  if (process.env.DIRECT_URL) candidates.push(["direct", process.env.DIRECT_URL]);
  if (process.env.DATABASE_URL) candidates.push(["pooler", process.env.DATABASE_URL]);
  return candidates;
}

function safe(error) {
  const message = error instanceof Error ? error.message : String(error);
  return message.replace(/postgres(?:ql)?:\/\/\S+/gi, "[redacted-url]");
}

const candidates = connectionCandidates();
if (candidates.length === 0) {
  console.log("COUNT_MIGRATION_RESULT skipped: no database URL in this environment.");
  process.exit(0);
}

let sql;
for (const [label, url] of candidates) {
  let host = "";
  try {
    host = new URL(url).hostname;
  } catch {
    console.log(`COUNT_MIGRATION_RESULT ${label} URL is not valid. Trying the next one.`);
    continue;
  }
  const client = postgres(url, {
    prepare: false,
    max: 1,
    connect_timeout: 20,
    idle_timeout: 5,
    ssl: host.includes("supabase") ? "require" : undefined,
  });
  try {
    await client`select 1 as ok`;
    sql = client;
    console.log(`COUNT_MIGRATION_RESULT connected via ${label}.`);
    break;
  } catch (error) {
    console.log(`COUNT_MIGRATION_RESULT could not connect via ${label}: ${safe(error)}`);
    await client.end({ timeout: 1 }).catch(() => {});
  }
}

if (!sql) {
  console.error("COUNT_MIGRATION_RESULT failed: no connection.");
  process.exit(1);
}

try {
  const before = await sql`
    select to_regclass('public.count_groups') as groups, to_regclass('public.count_terms') as terms
  `;
  if (before[0]?.groups == null || before[0]?.terms == null) {
    const statements = file
      .split("--> statement-breakpoint")
      .map((statement) => statement.trim())
      .filter(Boolean);
    for (const statement of statements) await sql.unsafe(statement);
    console.log("COUNT_MIGRATION_RESULT created count_groups and count_terms.");
  } else {
    console.log("COUNT_MIGRATION_RESULT tables already exist.");
  }

  await sql`create schema if not exists drizzle`;
  await sql`
    create table if not exists drizzle.__drizzle_migrations (
      id serial primary key,
      hash text not null,
      created_at numeric
    )
  `;
  const recorded = await sql`
    select 1 as present from drizzle.__drizzle_migrations where hash = ${hash} limit 1
  `;
  if (recorded.length === 0) {
    await sql`
      insert into drizzle.__drizzle_migrations (hash, created_at) values (${hash}, ${createdAt})
    `;
    console.log("COUNT_MIGRATION_RESULT recorded 0005_count_terms.");
  } else {
    console.log("COUNT_MIGRATION_RESULT 0005_count_terms was already recorded.");
  }

  const after = await sql`
    select to_regclass('public.count_groups') as groups, to_regclass('public.count_terms') as terms
  `;
  if (after[0]?.groups == null || after[0]?.terms == null) {
    throw new Error("Count tables are still missing after the migration.");
  }
  console.log(`COUNT_MIGRATION_RESULT ok groups=${after[0].groups} terms=${after[0].terms}`);
} catch (error) {
  console.error(`COUNT_MIGRATION_RESULT failed: ${safe(error)}`);
  process.exitCode = 1;
} finally {
  await sql.end({ timeout: 5 });
}
