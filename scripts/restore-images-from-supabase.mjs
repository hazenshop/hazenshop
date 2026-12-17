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

const primaryUrl = env.NEXT_PUBLIC_SUPABASE_URL;
const primaryKey = env.SUPABASE_SERVICE_ROLE_KEY || env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const backupUrl = env.NEXT_PUBLIC_SUPABASE_URL_BACKUP;
const backupKey = env.SUPABASE_SERVICE_ROLE_KEY_BACKUP || env.NEXT_PUBLIC_SUPABASE_ANON_KEY_BACKUP;

const primary = createClient(primaryUrl, primaryKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const backup =
  backupUrl && backupKey
    ? createClient(backupUrl, backupKey, {
        auth: { persistSession: false, autoRefreshToken: false },
      })
    : null;

const BUCKET = "product-images";

function toCleanId(name) {
  return name.replace(/\.[^/.]+$/, "").replace(/[^a-zA-Z0-9_-]/g, "_");
}

async function main() {
  const { data: files, error: listErr } = await primary.storage
    .from(BUCKET)
    .list("", { limit: 1000 });
  if (listErr || !files?.length) {
    throw new Error(`Failed to list ${BUCKET}: ${listErr?.message || "0 files"}`);
  }

  // Map cleanPublicId -> public Supabase Storage URL
  const idToPublicUrl = new Map();
  for (const f of files) {
    if (!f.name || f.name === ".emptyFolderPlaceholder") continue;
    const { data } = primary.storage.from(BUCKET).getPublicUrl(f.name);
    if (data?.publicUrl) {
      idToPublicUrl.set(toCleanId(f.name), data.publicUrl);
      idToPublicUrl.set(f.name.replace(/\.[^/.]+$/, ""), data.publicUrl);
    }
  }

  // Sanity-check that the first public URL actually loads with HTTP 200
  const sampleUrl = idToPublicUrl.values().next().value;
  const check = await fetch(sampleUrl, { method: "HEAD" });
  console.log(`Sample Supabase Storage check: HTTP ${check.status} -> ${sampleUrl}`);
  if (!check.ok) {
    throw new Error(`Supabase Storage URL is not publicly readable (HTTP ${check.status})`);
  }

  const resolveReplacement = (url) => {
    if (typeof url !== "string" || !url.includes("cloudinary.com")) return url;
    const fileName = url.split("/").pop() || "";
    const base = fileName.replace(/\.[^/.]+$/, "");
    return idToPublicUrl.get(base) || idToPublicUrl.get(toCleanId(base)) || url;
  };

  const dbs = [{ label: "PRIMARY", client: primary }];
  if (backup) dbs.push({ label: "BACKUP", client: backup });

  for (const { label, client } of dbs) {
    console.log(`\n=== Updating ${label} database ===`);

    // 1. Products
    const { data: products, error: pErr } = await client.from("products").select("id, images");
    if (pErr) {
      console.warn(`[${label}:products] Error:`, pErr.message);
    } else {
      let updatedProducts = 0;
      let restoredImgRefs = 0;
      for (const p of products || []) {
        if (!Array.isArray(p.images)) continue;
        let changed = false;
        const nextImages = p.images.map((img) => {
          const next = resolveReplacement(img);
          if (next !== img) {
            changed = true;
            restoredImgRefs++;
          }
          return next;
        });
        if (changed) {
          const { error: uErr } = await client
            .from("products")
            .update({ images: nextImages })
            .eq("id", p.id);
          if (!uErr) updatedProducts++;
        }
      }
      console.log(
        `[${label}:products] Updated ${updatedProducts} products (${restoredImgRefs} image URLs restored)`
      );
    }

    // 2. Categories
    const { data: categories } = await client.from("categories").select("id, image");
    let updatedCats = 0;
    for (const c of categories || []) {
      const next = resolveReplacement(c.image);
      if (next !== c.image) {
        const { error: uErr } = await client.from("categories").update({ image: next }).eq("id", c.id);
        if (!uErr) updatedCats++;
      }
    }
    console.log(`[${label}:categories] Updated ${updatedCats} categories`);

    // 3. Media table
    const { data: mediaRows } = await client.from("media").select("id, url");
    let updatedMedia = 0;
    for (const m of mediaRows || []) {
      const next = resolveReplacement(m.url);
      if (next !== m.url) {
        const { error: uErr } = await client.from("media").update({ url: next }).eq("id", m.id);
        if (!uErr) updatedMedia++;
      }
    }
    console.log(`[${label}:media] Updated ${updatedMedia} media rows`);

    // 4. Orders items thumbnails
    const { data: orders } = await client.from("orders").select("id, items");
    let updatedOrders = 0;
    for (const o of orders || []) {
      if (!Array.isArray(o.items)) continue;
      let changed = false;
      const nextItems = o.items.map((it) => {
        const next = resolveReplacement(it.productImage);
        if (next !== it.productImage) {
          changed = true;
          return { ...it, productImage: next };
        }
        return it;
      });
      if (changed) {
        const { error: uErr } = await client
          .from("orders")
          .update({ items: nextItems })
          .eq("id", o.id);
        if (!uErr) updatedOrders++;
      }
    }
    console.log(`[${label}:orders] Updated ${updatedOrders} orders`);
  }

  // 5. Local .data/*.json files
  const dataDir = path.join(process.cwd(), ".data");
  for (const f of ["products.json", "categories.json", "media.json", "orders.json"]) {
    const fp = path.join(dataDir, f);
    if (!fs.existsSync(fp)) continue;
    let raw = fs.readFileSync(fp, "utf-8");
    let count = 0;
    raw = raw.replace(/https:\/\/res\.cloudinary\.com\/[^"'\s]+/g, (match) => {
      const next = resolveReplacement(match);
      if (next !== match) count++;
      return next;
    });
    if (count > 0) {
      fs.writeFileSync(fp, raw, "utf-8");
      console.log(`[.data/${f}] Restored ${count} URLs`);
    }
  }
}

main().catch((err) => {
  console.error("Restore failed:", err);
  process.exit(1);
});
