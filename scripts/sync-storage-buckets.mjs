import fs from "fs";
import path from "path";
import { createClient } from "@supabase/supabase-js";

const envPath = path.join(process.cwd(), ".env.local");
const env = Object.fromEntries(
  fs
    .readFileSync(envPath, "utf-8")
    .split(/\r?\n/)
    .filter((l) => l.includes("=") && !l.trim().startsWith("#"))
    .map((l) => {
      const i = l.indexOf("=");
      return [l.slice(0, i).trim(), l.slice(i + 1).trim()];
    })
);

const primary = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const backup = createClient(
  env.NEXT_PUBLIC_SUPABASE_URL_BACKUP,
  env.SUPABASE_SERVICE_ROLE_KEY_BACKUP,
  { auth: { persistSession: false, autoRefreshToken: false } }
);

const BUCKET = "product-images";

async function ensurePublicBucket(client, label) {
  const { data: buckets, error } = await client.storage.listBuckets();
  if (error) throw new Error(`[${label}] listBuckets failed: ${error.message}`);
  const existing = (buckets || []).find((b) => b.name === BUCKET);
  if (!existing) {
    const { error: cErr } = await client.storage.createBucket(BUCKET, {
      public: true,
      fileSizeLimit: 10485760,
    });
    if (cErr) throw new Error(`[${label}] createBucket failed: ${cErr.message}`);
    console.log(`[${label}] Created public bucket '${BUCKET}'`);
  } else if (!existing.public) {
    await client.storage.updateBucket(BUCKET, { public: true });
    console.log(`[${label}] Marked bucket '${BUCKET}' as public`);
  } else {
    console.log(`[${label}] Public bucket '${BUCKET}' ready`);
  }
}

async function copyMissing(srcClient, dstClient, srcLabel, dstLabel, missingFiles) {
  let copied = 0;
  let failed = 0;
  const CONCURRENCY = 8;

  for (let i = 0; i < missingFiles.length; i += CONCURRENCY) {
    const batch = missingFiles.slice(i, i + CONCURRENCY);
    await Promise.all(
      batch.map(async (f) => {
        try {
          const { data: pub } = srcClient.storage.from(BUCKET).getPublicUrl(f.name);
          const res = await fetch(pub.publicUrl);
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const buf = Buffer.from(await res.arrayBuffer());
          const { error: uErr } = await dstClient.storage.from(BUCKET).upload(f.name, buf, {
            contentType: f.metadata?.mimetype || "image/webp",
            upsert: true,
          });
          if (uErr) throw new Error(uErr.message);
          copied++;
        } catch (err) {
          failed++;
          console.warn(`[${srcLabel}->${dstLabel}] Failed ${f.name}: ${err.message}`);
        }
      })
    );
  }
  console.log(`[${srcLabel}->${dstLabel}] Copied ${copied} files (${failed} failed)`);
}

async function main() {
  await ensurePublicBucket(primary, "PRIMARY");
  await ensurePublicBucket(backup, "BACKUP");

  const [pList, bList] = await Promise.all([
    primary.storage.from(BUCKET).list("", { limit: 1000 }),
    backup.storage.from(BUCKET).list("", { limit: 1000 }),
  ]);

  const pFiles = (pList.data || []).filter((f) => f.name && f.name !== ".emptyFolderPlaceholder");
  const bFiles = (bList.data || []).filter((f) => f.name && f.name !== ".emptyFolderPlaceholder");

  const pNames = new Set(pFiles.map((f) => f.name));
  const bNames = new Set(bFiles.map((f) => f.name));

  const missingOnBackup = pFiles.filter((f) => !bNames.has(f.name));
  const missingOnPrimary = bFiles.filter((f) => !pNames.has(f.name));

  console.log(
    `Primary files: ${pFiles.length} | Backup files: ${bFiles.length} | To Backup: ${missingOnBackup.length} | To Primary: ${missingOnPrimary.length}`
  );

  if (missingOnBackup.length > 0) {
    await copyMissing(primary, backup, "PRIMARY", "BACKUP", missingOnBackup);
  }
  if (missingOnPrimary.length > 0) {
    await copyMissing(backup, primary, "BACKUP", "PRIMARY", missingOnPrimary);
  }

  // Verify sample URL on BACKUP
  if (pFiles[0]) {
    const { data } = backup.storage.from(BUCKET).getPublicUrl(pFiles[0].name);
    const check = await fetch(data.publicUrl, { method: "HEAD" });
    console.log(`Backup sample check: HTTP ${check.status} -> ${data.publicUrl}`);
  }
}

main().catch((err) => {
  console.error("Storage sync failed:", err);
  process.exit(1);
});
