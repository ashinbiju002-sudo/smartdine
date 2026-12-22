// One-time copy of the old SQLite database into an empty PostgreSQL database.
//   npx tsx scripts/copy-sqlite-to-postgres.ts prisma/dev.db
// Opens SQLite read-only. Refuses to run if any target table has rows. Everything is copied in one
// transaction, then every row is read back and compared; a difference undoes the whole copy.
import { createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { Prisma, PrismaClient } from "@prisma/client";

type Row = Record<string, unknown>;
type Delegate = { count(): Promise<number>; createMany(a: { data: Row[] }): Promise<unknown>; findMany(): Promise<Row[]> };

const NEW_TABLES = ["RateLimit"]; // did not exist in SQLite
const file = process.argv[2];
if (!file) throw new Error("Pass the path of the SQLite file.");

const sqlite = new DatabaseSync(file, { readOnly: true });
const prisma = new PrismaClient({ datasources: { db: { url: process.env.SUPABASE_DIRECT_URL } } });
const models = Prisma.dmmf.datamodel.models;

/** Parents before children, following foreign keys. */
function inOrder() {
  const done = new Set<string>();
  const out: typeof models[number][] = [];
  while (out.length < models.length) {
    const next = models.filter((m) => !done.has(m.name) && m.fields.every((f) => !f.relationFromFields?.length || f.type === m.name || done.has(f.type)));
    if (!next.length) throw new Error("Circular foreign keys");
    for (const m of next) {
      done.add(m.name);
      out.push(m);
    }
  }
  return out;
}

const scalars = (m: (typeof models)[number]) => m.fields.filter((f) => f.kind === "scalar");
const delegate = (c: unknown, name: string) => (c as Record<string, Delegate>)[name[0].toLowerCase() + name.slice(1)];

function read(m: (typeof models)[number]): Row[] {
  const rows = sqlite.prepare(`SELECT * FROM "${m.name}"`).all() as Row[];
  return rows.map((row) => {
    const out: Row = {};
    for (const f of scalars(m)) {
      const v = row[f.name];
      if (v === undefined) throw new Error(`${m.name}.${f.name} is missing in SQLite`);
      if (v === null) out[f.name] = null;
      else if (f.type === "DateTime") out[f.name] = new Date(v as number | string);
      else if (f.type === "Boolean") out[f.name] = Boolean(v);
      else out[f.name] = v;
    }
    return out;
  });
}

function digest(m: (typeof models)[number], rows: Row[]): string {
  const names = scalars(m).map((f) => f.name);
  const lines = rows.map((r) => JSON.stringify(names.map((n) => r[n]))).sort();
  return createHash("sha256").update(lines.join("\n")).digest("hex");
}

async function main() {
  const order = inOrder().filter((m) => !NEW_TABLES.includes(m.name));
  const source = order.map((m) => ({ m, rows: read(m) }));
  await prisma.$transaction(
    async (tx) => {
      for (const { m } of source) {
        if ((await delegate(tx, m.name).count()) > 0) throw new Error(`${m.name} already has rows in the target; nothing was copied.`);
      }
      for (const { m, rows } of source) {
        for (let i = 0; i < rows.length; i += 500) await delegate(tx, m.name).createMany({ data: rows.slice(i, i + 500) });
        const copied = await delegate(tx, m.name).findMany();
        if (copied.length !== rows.length || digest(m, copied) !== digest(m, rows)) throw new Error(`${m.name} differs after copying; everything was undone.`);
        console.log(`${m.name.padEnd(20)} ${String(rows.length).padStart(5)} rows, identical`);
      }
    },
    { maxWait: 20_000, timeout: 180_000 },
  );
  console.log(`Copied ${source.reduce((n, s) => n + s.rows.length, 0)} rows.`);
}

main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
