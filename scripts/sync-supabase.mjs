import fs from "fs";
import path from "path";
import { createClient } from "@supabase/supabase-js";

// Load .env.local
const envPath = path.join(process.cwd(), ".env.local");
if (fs.existsSync(envPath)) {
  fs.readFileSync(envPath, "utf-8")
    .split(/\r?\n/)
    .forEach((line) => {
      const idx = line.indexOf("=");
      if (idx > 0) {
        const key = line.slice(0, idx).trim();
        const val = line.slice(idx + 1).trim();
        if (key && !key.startsWith("#") && !process.env[key]) {
          process.env[key] = val;
        }
      }
    });
}

const primaryUrl = (process.env.NEXT_PUBLIC_SUPABASE_URL || "").trim().replace(/\/+$/, "");
const primaryKey = (
  process.env.SUPABASE_SERVICE_ROLE_KEY ||
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
  ""
).trim();

const backupUrl = (
  process.env.NEXT_PUBLIC_SUPABASE_URL_BACKUP ||
  process.env.BACKUP_SUPABASE_URL ||
  ""
)
  .trim()
  .replace(/\/+$/, "");
const backupKey = (
  process.env.SUPABASE_SERVICE_ROLE_KEY_BACKUP ||
  process.env.BACKUP_SUPABASE_SERVICE_ROLE_KEY ||
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY_BACKUP ||
  ""
).trim();

if (!primaryUrl || !primaryKey || !backupUrl || !backupKey) {
  console.error("Both PRIMARY and BACKUP Supabase variables must be set in .env.local");
  process.exit(1);
}

const primary = createClient(primaryUrl, primaryKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const backup = createClient(backupUrl, backupKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const TABLES = [
  {
    name: "categories",
    normalize: ({ cover_image, ...rest }) => ({
      ...rest,
      image: rest.image || cover_image || "/logo.jpg",
    }),
  },
  { name: "products", normalize: (r) => r },
  { name: "orders", normalize: (r) => r },
  {
    name: "site_settings",
    normalize: ({ homepage_poster_url, homepage_poster_link, homepage_poster_active, ...rest }) =>
      rest,
  },
  { name: "media", normalize: (r) => r },
];

function getTs(row) {
  const t = row.updated_at || row.created_at;
  return t ? Date.parse(t) || 0 : 0;
}

async function upsertInChunks(client, table, rows, chunkSize = 50) {
  for (let i = 0; i < rows.length; i += chunkSize) {
    const chunk = rows.slice(i, i + chunkSize);
    const { error } = await client.from(table).upsert(chunk);
    if (error) throw new Error(error.message);
  }
}

async function main() {
  console.log("=== Two-Way Supabase Mirror Sync (Newest-Wins) ===");
  console.log("PRIMARY:", primaryUrl);
  console.log("BACKUP :", backupUrl);

  for (const tbl of TABLES) {
    const [pRes, bRes] = await Promise.all([
      primary.from(tbl.name).select("*"),
      backup.from(tbl.name).select("*"),
    ]);

    if (pRes.error || bRes.error) {
      console.warn(
        `[${tbl.name}] Cannot sync yet — ${
          pRes.error ? `PRIMARY: ${pRes.error.message}` : `BACKUP: ${bRes.error.message}`
        }`
      );
      continue;
    }

    const pMap = new Map((pRes.data || []).map((r) => [String(r.id), tbl.normalize(r)]));
    const bMap = new Map((bRes.data || []).map((r) => [String(r.id), tbl.normalize(r)]));
    const allIds = new Set([...pMap.keys(), ...bMap.keys()]);

    const toPrimary = [];
    const toBackup = [];

    for (const id of allIds) {
      const pRow = pMap.get(id);
      const bRow = bMap.get(id);
      if (pRow && !bRow) toBackup.push(pRow);
      else if (bRow && !pRow) toPrimary.push(bRow);
      else if (pRow && bRow && JSON.stringify(pRow) !== JSON.stringify(bRow)) {
        if (getTs(bRow) > getTs(pRow)) toPrimary.push(bRow);
        else if (getTs(pRow) > getTs(bRow)) toBackup.push(pRow);
      }
    }

    if (toBackup.length > 0) await upsertInChunks(backup, tbl.name, toBackup);
    if (toPrimary.length > 0) await upsertInChunks(primary, tbl.name, toPrimary);

    console.log(
      `[${tbl.name}] ✓ Synced (Total: ${allIds.size}, PRIMARY->BACKUP: ${toBackup.length}, BACKUP->PRIMARY: ${toPrimary.length})`
    );
  }
}

main().catch((err) => {
  console.error("Sync error:", err);
  process.exit(1);
});
