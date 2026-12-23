import { cache } from "react";
import { revalidatePath, revalidateTag, unstable_cache } from "next/cache";
import { db } from "./db";
import { resolveStorageUrl } from "./supabase";
import { SiteSettings } from "./types";

/**
 * Strips private admin/API credentials before passing SiteSettings to Client Components
 * so secrets are never serialized into public HTML/RSC payloads.
 */
export function toPublicSettings(settings: SiteSettings): SiteSettings {
  return {
    ...settings,
    facebookAccessToken: "",
    steadfastApiKey: "",
    steadfastSecretKey: "",
    pathaoClientId: "",
    pathaoClientSecret: "",
    pathaoUsername: "",
    pathaoPassword: "",
    telegramBotToken: "",
    telegramChatId: "",
    blacklistedPhones: [],
  };
}

const fetchCachedSettings = unstable_cache(
  async () => db.getSettings(),
  ["catalog-settings"],
  { revalidate: 3600, tags: ["catalog"] }
);

const fetchCachedCategories = unstable_cache(
  async () => db.getCategories(),
  ["catalog-categories"],
  { revalidate: 3600, tags: ["catalog"] }
);

const fetchCachedProducts = unstable_cache(
  async () => db.getProducts(),
  ["catalog-products"],
  { revalidate: 3600, tags: ["catalog"] }
);

export const getCachedSettings = cache(() => fetchCachedSettings());

export const getCachedCategories = cache(async () => {
  const categories = await fetchCachedCategories();
  return categories.map((c) => ({
    ...c,
    image: resolveStorageUrl(c.image) || "/logo.jpg",
  }));
});

export const getCachedProducts = cache(async () => {
  const products = await fetchCachedProducts();
  return products.map((p) => ({
    ...p,
    images: (p.images || []).map((u) => resolveStorageUrl(u)).filter(Boolean),
  }));
});

export const getCachedProductBySlug = cache(async (slug: string) => {
  const products = await getCachedProducts();
  return (
    products.find((p) => p.slug === slug || p.id === slug || p.sku === slug) ||
    (await db.getProductBySlug(slug))
  );
});

export function revalidateCatalog() {
  try {
    revalidateTag("catalog");
    revalidatePath("/", "layout");
  } catch {
    // ignore outside request context
  }
}
