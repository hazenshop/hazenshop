import { createClient } from "@supabase/supabase-js";

const primaryUrl = (process.env.NEXT_PUBLIC_SUPABASE_URL || "").trim().replace(/\/+$/, "");
const primaryAnonKey = (process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "").trim();
const primaryServiceRoleKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim();

const backupUrl = (
  process.env.NEXT_PUBLIC_SUPABASE_URL_BACKUP ||
  process.env.BACKUP_SUPABASE_URL ||
  ""
)
  .trim()
  .replace(/\/+$/, "");
const backupAnonKey = (
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY_BACKUP ||
  process.env.BACKUP_SUPABASE_ANON_KEY ||
  ""
).trim();
const backupServiceRoleKey = (
  process.env.SUPABASE_SERVICE_ROLE_KEY_BACKUP ||
  process.env.BACKUP_SUPABASE_SERVICE_ROLE_KEY ||
  ""
).trim();

const hasPrimary = Boolean(
  primaryUrl && primaryAnonKey && !primaryUrl.includes("your-project")
);
const hasBackup = Boolean(
  backupUrl && (backupAnonKey || backupServiceRoleKey) && !backupUrl.includes("your-project")
);

export const isSupabaseConfigured = hasPrimary || hasBackup;

// Remember when primary or backup is quota-restricted or down so reads & storage URLs route to the healthy host
let primaryUnhealthyUntil = 0;
let backupUnhealthyUntil = 0;
const COOLDOWN_MS = 5 * 60 * 1000; // 5 minutes

export function resolveStorageUrl(url?: string): string {
  if (!url) return "";
  if (url.includes("res.cloudinary.com/wnnqz34y/")) return "";

  if (hasPrimary && hasBackup && primaryUrl !== backupUrl) {
    const now = Date.now();
    const primaryDown = now < primaryUnhealthyUntil;
    const backupDown = now < backupUnhealthyUntil;

    if (primaryDown && !backupDown && url.startsWith(`${primaryUrl}/storage/`)) {
      return backupUrl + url.slice(primaryUrl.length);
    }
    if (backupDown && !primaryDown && url.startsWith(`${backupUrl}/storage/`)) {
      return primaryUrl + url.slice(backupUrl.length);
    }
  }
  return url;
}

async function isQuotaOrServerError(res: Response): Promise<boolean> {
  if (res.status >= 500 || res.status === 402 || res.status === 429) return true;
  if (!res.ok) {
    try {
      const text = await res.clone().text();
      if (
        text.includes("exceed_egress_quota") ||
        text.includes("Service for this project is restricted") ||
        text.includes("exceed_")
      ) {
        return true;
      }
    } catch {
      // ignore clone read errors
    }
  }
  return false;
}

function createDualSupabaseFetch(
  baseUrl: string,
  pUrl: string,
  pKey: string,
  bUrl: string,
  bKey: string
): typeof fetch {
  return async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const rawUrl =
      typeof input === "string"
        ? input
        : input instanceof URL
        ? input.toString()
        : input.url;

    // If only one target is configured, use standard fetch
    if (!hasPrimary || !hasBackup || !pUrl || !bUrl || pUrl === bUrl) {
      return fetch(input, init);
    }

    const method = (init?.method || (input instanceof Request ? input.method : "GET")).toUpperCase();
    const isRead = method === "GET" || method === "HEAD";

    const executeForTarget = (targetUrl: string, targetKey: string) => {
      const rewrittenUrl = rawUrl.startsWith(baseUrl)
        ? targetUrl + rawUrl.slice(baseUrl.length)
        : rawUrl.replace(pUrl, targetUrl).replace(bUrl, targetUrl);

      const headers = new Headers(
        init?.headers || (input instanceof Request ? input.headers : undefined)
      );
      headers.set("apikey", targetKey);
      headers.set("Authorization", `Bearer ${targetKey}`);

      return fetch(rewrittenUrl, {
        ...init,
        method,
        headers,
      });
    };

    if (isRead) {
      const preferBackup = Date.now() < primaryUnhealthyUntil;
      const first = preferBackup
        ? { label: "BACKUP", url: bUrl, key: bKey }
        : { label: "PRIMARY", url: pUrl, key: pKey };
      const second = preferBackup
        ? { label: "PRIMARY", url: pUrl, key: pKey }
        : { label: "BACKUP", url: bUrl, key: bKey };

      try {
        const res1 = await executeForTarget(first.url, first.key);
        if (!(await isQuotaOrServerError(res1))) {
          return res1;
        }
        if (first.label === "PRIMARY") {
          primaryUnhealthyUntil = Date.now() + COOLDOWN_MS;
        } else {
          backupUnhealthyUntil = Date.now() + COOLDOWN_MS;
        }
      } catch {
        if (first.label === "PRIMARY") {
          primaryUnhealthyUntil = Date.now() + COOLDOWN_MS;
        } else {
          backupUnhealthyUntil = Date.now() + COOLDOWN_MS;
        }
      }

      const res2 = await executeForTarget(second.url, second.key);
      if (await isQuotaOrServerError(res2)) {
        if (second.label === "PRIMARY") {
          primaryUnhealthyUntil = Date.now() + COOLDOWN_MS;
        } else {
          backupUnhealthyUntil = Date.now() + COOLDOWN_MS;
        }
      }
      return res2;
    }

    // Write operation (POST / PATCH / PUT / DELETE): Dual-write to both Primary & Backup in parallel
    const [primaryResult, backupResult] = await Promise.allSettled([
      executeForTarget(pUrl, pKey),
      executeForTarget(bUrl, bKey),
    ]);

    let primaryRes: Response | null =
      primaryResult.status === "fulfilled" ? primaryResult.value : null;
    let backupRes: Response | null =
      backupResult.status === "fulfilled" ? backupResult.value : null;

    if (primaryRes && !(await isQuotaOrServerError(primaryRes))) {
      if (backupRes && (await isQuotaOrServerError(backupRes))) {
        backupUnhealthyUntil = Date.now() + COOLDOWN_MS;
      }
      return primaryRes;
    }
    if (primaryRes) {
      primaryUnhealthyUntil = Date.now() + COOLDOWN_MS;
    }
    if (backupRes) {
      if (await isQuotaOrServerError(backupRes)) {
        backupUnhealthyUntil = Date.now() + COOLDOWN_MS;
      }
      return backupRes;
    }
    if (primaryRes) {
      return primaryRes;
    }
    throw primaryResult.status === "rejected"
      ? primaryResult.reason
      : new Error("Both primary and backup Supabase write requests failed.");
  };
}

const activeBaseUrl = hasPrimary ? primaryUrl : backupUrl;
const activeAnonKey = hasPrimary ? primaryAnonKey : backupAnonKey || backupServiceRoleKey;
const activeAdminKey = hasPrimary
  ? primaryServiceRoleKey || primaryAnonKey
  : backupServiceRoleKey || backupAnonKey;

export const supabase = isSupabaseConfigured
  ? createClient(activeBaseUrl, activeAnonKey, {
      global: {
        fetch: createDualSupabaseFetch(
          activeBaseUrl,
          primaryUrl,
          primaryAnonKey,
          backupUrl,
          backupAnonKey || backupServiceRoleKey
        ),
      },
    })
  : null;

// Privileged admin client for server-side storage and admin tasks (with automatic Primary + Backup failover & dual-write)
export const supabaseAdmin = isSupabaseConfigured
  ? createClient(activeBaseUrl, activeAdminKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
      global: {
        fetch: createDualSupabaseFetch(
          activeBaseUrl,
          primaryUrl,
          primaryServiceRoleKey || primaryAnonKey,
          backupUrl,
          backupServiceRoleKey || backupAnonKey
        ),
      },
    })
  : null;
