import { createClient, SupabaseClient } from "@supabase/supabase-js";

const TABLES_TO_SYNC = [
  {
    name: "categories",
    stripCols: ["cover_image"],
    normalize: (row: Record<string, any>) => {
      const { cover_image, ...rest } = row;
      return { ...rest, image: rest.image || cover_image || "/logo.jpg" };
    },
  },
  {
    name: "products",
    stripCols: [],
    normalize: (row: Record<string, any>) => row,
  },
  {
    name: "orders",
    stripCols: [],
    normalize: (row: Record<string, any>) => row,
  },
  {
    name: "site_settings",
    stripCols: ["homepage_poster_url", "homepage_poster_link", "homepage_poster_active"],
    normalize: (row: Record<string, any>) => {
      const { homepage_poster_url, homepage_poster_link, homepage_poster_active, ...rest } = row;
      return rest;
    },
  },
  {
    name: "media",
    stripCols: [],
    normalize: (row: Record<string, any>) => row,
  },
];

function getRowTimestamp(row: Record<string, any>): number {
  const ts = row.updated_at || row.created_at;
  if (!ts) return 0;
  const parsed = Date.parse(ts);
  return isNaN(parsed) ? 0 : parsed;
}

function isRowDifferent(a: Record<string, any>, b: Record<string, any>): boolean {
  return JSON.stringify(a) !== JSON.stringify(b);
}

async function upsertChunks(client: SupabaseClient, table: string, rows: Record<string, any>[], chunkSize = 50) {
  for (let i = 0; i < rows.length; i += chunkSize) {
    const chunk = rows.slice(i, i + chunkSize);
    const { error } = await client.from(table).upsert(chunk);
    if (error) {
      throw new Error(error.message);
    }
  }
}

export interface SyncTableReport {
  table: string;
  primaryToBackup: number;
  backupToPrimary: number;
  totalMerged: number;
  error?: string;
}

export interface SyncResult {
  synced: boolean;
  reason?: string;
  timestamp: string;
  tables: SyncTableReport[];
}

let lastSyncTimestamp = 0;
const MIN_SYNC_INTERVAL_MS = 10 * 60 * 1000; // Throttle automatic syncs to at most once per 10 mins per instance

export async function syncSupabaseDatabases(options?: { force?: boolean }): Promise<SyncResult> {
  const now = Date.now();
  if (!options?.force && now - lastSyncTimestamp < MIN_SYNC_INTERVAL_MS) {
    return {
      synced: false,
      reason: "Skipped (recently synced within 10 minutes)",
      timestamp: new Date().toISOString(),
      tables: [],
    };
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
    process.env.BACKUP_SUPABASE_ANON_KEY ||
    ""
  ).trim();

  if (!primaryUrl || !primaryKey || !backupUrl || !backupKey || primaryUrl === backupUrl) {
    return {
      synced: false,
      reason: "Both Primary and Backup Supabase credentials are required for mirroring.",
      timestamp: new Date().toISOString(),
      tables: [],
    };
  }

  const primaryClient = createClient(primaryUrl, primaryKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const backupClient = createClient(backupUrl, backupKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const reports: SyncTableReport[] = [];

  for (const tbl of TABLES_TO_SYNC) {
    const [pRes, bRes] = await Promise.all([
      primaryClient.from(tbl.name).select("*"),
      backupClient.from(tbl.name).select("*"),
    ]);

    if (pRes.error || bRes.error) {
      reports.push({
        table: tbl.name,
        primaryToBackup: 0,
        backupToPrimary: 0,
        totalMerged: 0,
        error: pRes.error?.message || bRes.error?.message || "Table query failed",
      });
      continue;
    }

    const pRows = (pRes.data || []).map(tbl.normalize);
    const bRows = (bRes.data || []).map(tbl.normalize);

    const pMap = new Map<string, Record<string, any>>();
    const bMap = new Map<string, Record<string, any>>();

    for (const r of pRows) if (r.id) pMap.set(String(r.id), r);
    for (const r of bRows) if (r.id) bMap.set(String(r.id), r);

    const allIds = new Set<string>([...Array.from(pMap.keys()), ...Array.from(bMap.keys())]);
    const toUploadToPrimary: Record<string, any>[] = [];
    const toUploadToBackup: Record<string, any>[] = [];

    for (const id of Array.from(allIds)) {
      const pRow = pMap.get(id);
      const bRow = bMap.get(id);

      if (pRow && !bRow) {
        toUploadToBackup.push(pRow);
      } else if (bRow && !pRow) {
        toUploadToPrimary.push(bRow);
      } else if (pRow && bRow && isRowDifferent(pRow, bRow)) {
        const pTs = getRowTimestamp(pRow);
        const bTs = getRowTimestamp(bRow);
        if (bTs > pTs) {
          toUploadToPrimary.push(bRow);
        } else if (pTs > bTs) {
          toUploadToBackup.push(pRow);
        }
      }
    }

    try {
      if (toUploadToBackup.length > 0) {
        await upsertChunks(backupClient, tbl.name, toUploadToBackup);
      }
      if (toUploadToPrimary.length > 0) {
        await upsertChunks(primaryClient, tbl.name, toUploadToPrimary);
      }
      reports.push({
        table: tbl.name,
        primaryToBackup: toUploadToBackup.length,
        backupToPrimary: toUploadToPrimary.length,
        totalMerged: allIds.size,
      });
    } catch (err: any) {
      reports.push({
        table: tbl.name,
        primaryToBackup: toUploadToBackup.length,
        backupToPrimary: toUploadToPrimary.length,
        totalMerged: allIds.size,
        error: err.message,
      });
    }
  }

  lastSyncTimestamp = now;
  return {
    synced: reports.some((r) => !r.error),
    timestamp: new Date().toISOString(),
    tables: reports,
  };
}
