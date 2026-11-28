import fs from "fs";
import path from "path";
import { createClient } from "@supabase/supabase-js";

// Load .env.local
const envPath = path.join(process.cwd(), ".env.local");
const env = {};
if (fs.existsSync(envPath)) {
  fs.readFileSync(envPath, "utf-8")
    .split(/\r?\n/)
    .forEach((line) => {
      const idx = line.indexOf("=");
      if (idx > 0) {
        const key = line.slice(0, idx).trim();
        const val = line.slice(idx + 1).trim();
        if (key && !key.startsWith("#")) env[key] = val;
      }
    });
}

const targets = [
  {
    label: "PRIMARY",
    url: process.env.NEXT_PUBLIC_SUPABASE_URL || env.NEXT_PUBLIC_SUPABASE_URL,
    key:
      process.env.SUPABASE_SERVICE_ROLE_KEY ||
      env.SUPABASE_SERVICE_ROLE_KEY ||
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
      env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  },
  {
    label: "BACKUP",
    url: process.env.NEXT_PUBLIC_SUPABASE_URL_BACKUP || env.NEXT_PUBLIC_SUPABASE_URL_BACKUP,
    key:
      process.env.SUPABASE_SERVICE_ROLE_KEY_BACKUP ||
      env.SUPABASE_SERVICE_ROLE_KEY_BACKUP ||
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY_BACKUP ||
      env.NEXT_PUBLIC_SUPABASE_ANON_KEY_BACKUP,
  },
].filter((t) => t.url && t.key);

if (targets.length === 0) {
  console.error("No Supabase targets found in .env.local");
  process.exit(1);
}

const backupPath = path.join(process.cwd(), "backup.json");
if (!fs.existsSync(backupPath)) {
  console.error("backup.json not found in project root!");
  process.exit(1);
}

const raw = JSON.parse(fs.readFileSync(backupPath, "utf-8"));
const backup = Array.isArray(raw) ? raw[0]?.full_backup || raw[0] : raw.full_backup || raw;

async function upsertInChunks(supabase, label, table, rows, chunkSize = 50) {
  if (!Array.isArray(rows) || rows.length === 0) {
    console.log(`[${label}:${table}] 0 rows to restore.`);
    return;
  }
  console.log(`[${label}:${table}] Restoring ${rows.length} rows...`);
  for (let i = 0; i < rows.length; i += chunkSize) {
    const chunk = rows.slice(i, i + chunkSize);
    const { error } = await supabase.from(table).upsert(chunk);
    if (error) {
      throw new Error(error.message || JSON.stringify(error));
    }
  }
  console.log(`[${label}:${table}] ✓ Successfully restored ${rows.length} rows.`);
}

async function restoreToTarget(target) {
  console.log(`\n=== Restoring backup.json to [${target.label}] ${target.url} ===`);
  const supabase = createClient(target.url, target.key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  try {
    const cleanCategories = (backup.categories || []).map(({ cover_image, ...rest }) => ({
      ...rest,
      image: rest.image || cover_image || "/logo.jpg",
    }));

    const cleanSettings = (backup.site_settings || []).map(
      ({ homepage_poster_url, homepage_poster_link, homepage_poster_active, ...rest }) => rest
    );

    await upsertInChunks(supabase, target.label, "categories", cleanCategories);
    await upsertInChunks(supabase, target.label, "products", backup.products || []);
    await upsertInChunks(supabase, target.label, "orders", backup.orders || []);
    await upsertInChunks(supabase, target.label, "site_settings", cleanSettings);

    const mediaPath = path.join(process.cwd(), ".data", "media.json");
    if (fs.existsSync(mediaPath)) {
      try {
        const localMedia = JSON.parse(fs.readFileSync(mediaPath, "utf-8"));
        if (Array.isArray(localMedia) && localMedia.length > 0) {
          const mediaRows = localMedia.map((m, idx) => ({
            id: m.id || `media-${idx}`,
            filename: m.filename || m.name || (m.url ? path.basename(m.url) : `image-${idx}.webp`),
            url: m.url,
            size_bytes: m.sizeBytes || m.size_bytes || m.size || 0,
            mime_type: m.mimeType || m.mime_type || "image/webp",
            width: m.width || null,
            height: m.height || null,
            created_at: m.createdAt || m.created_at || new Date().toISOString(),
          }));
          await upsertInChunks(supabase, target.label, "media", mediaRows);
        }
      } catch (e) {
        console.warn(`[${target.label}:media] Skipped optional media restore:`, e.message);
      }
    }
    console.log(`=== [${target.label}] Restore completed successfully! ===`);
    return true;
  } catch (err) {
    console.warn(`=== [${target.label}] Skipped/Failed (${err.message}) ===`);
    return false;
  }
}

async function main() {
  let anySuccess = false;
  for (const target of targets) {
    const ok = await restoreToTarget(target);
    if (ok) anySuccess = true;
  }
  if (!anySuccess) {
    console.error("\nRestore failed on all configured Supabase targets.");
    process.exit(1);
  }
}

main();
