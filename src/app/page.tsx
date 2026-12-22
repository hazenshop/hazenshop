import React from "react";
import {
  Sparkles,
  MessageCircle,
} from "lucide-react";
import { getCachedCategories, getCachedProducts, getCachedSettings } from "@/lib/queries";
import InfiniteProductFeed, { ProductSection } from "@/components/product/InfiniteProductFeed";
import TrustBadges from "@/components/footer/TrustBadges";

export const revalidate = 3600; // ISR cached for 1h, purged instantly on admin edits

export default async function HomePage() {
  const [settings, categories, allProducts] = await Promise.all([
    getCachedSettings(),
    getCachedCategories(),
    getCachedProducts(),
  ]);

  const isComforter = (value?: string) => (value || "").toLowerCase().includes("comforter");

  const orderedCategories = [...categories].sort((a, b) => {
    const aIsComforter = isComforter(a.slug) || isComforter(a.name);
    const bIsComforter = isComforter(b.slug) || isComforter(b.name);
    if (aIsComforter === bIsComforter) return 0;
    return aIsComforter ? -1 : 1;
  });

  const orderedProducts = [...allProducts].sort((a, b) => {
    const aIsComforter = isComforter(a.category) || isComforter(a.name);
    const bIsComforter = isComforter(b.category) || isComforter(b.name);
    if (aIsComforter === bIsComforter) return 0;
    return aIsComforter ? -1 : 1;
  });

  const flashSaleProducts = orderedProducts.filter((p) => p.flashSale);
  const cleanWhatsApp = (settings.whatsappNumber || "01700000000").replace(/[^0-9]/g, "");

  const sections: ProductSection[] = [];

  if (flashSaleProducts.length > 0) {
    sections.push({
      id: "flash-sale",
      badge: "Flash Deals",
      subtitle: "সীমিত সময়ের বিশেষ মূল্যছাড়",
      title: "হট ডিল ও স্পেশাল অফার",
      variant: "flash",
      products: flashSaleProducts,
    });
  }

  for (const category of orderedCategories) {
    const catProducts = orderedProducts.filter((p) => p.category === category.slug);
    if (catProducts.length > 0) {
      sections.push({
        id: category.id,
        badge: "Collection",
        title: category.name,
        products: catProducts,
      });
    }
  }

  if (
    orderedProducts.length > 0 &&
    orderedCategories.every((c) => orderedProducts.filter((p) => p.category === c.slug).length === 0)
  ) {
    sections.push({
      id: "all-products-fallback",
      badge: "Featured",
      title: "সকল পণ্য",
      products: orderedProducts,
    });
  }

  return (
    <div className="space-y-10 sm:space-y-14 pb-16 pt-2 sm:pt-4">
      {sections.length > 0 && <InfiniteProductFeed sections={sections} batchSize={12} />}

      {/* 4. EMPTY CATALOG GRACEFUL STATE */}
      {allProducts.length === 0 && (
        <section className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8">
          <div className="bg-white rounded-3xl p-8 sm:p-14 text-center border border-black/[0.06] shadow-subtle space-y-4 max-w-2xl mx-auto">
            <div className="w-14 h-14 rounded-full bg-brand-maroon-50 text-brand-maroon-700 flex items-center justify-center mx-auto">
              <Sparkles className="w-6 h-6" />
            </div>
            <h3 className="font-heading font-extrabold text-lg sm:text-2xl text-slate-900">
              নতুন এক্সক্লুসিভ কালেকশন যুক্ত হচ্ছে
            </h3>
            <p className="text-xs sm:text-sm text-slate-500 font-normal leading-relaxed">
              আমাদের প্রিমিয়াম বেডশিট ও জানালার পর্দা কালেকশন প্রস্তুত হচ্ছে। সরাসরি হোয়াটসঅ্যাপে নক দিয়ে বিস্তারিত জানতে পারেন।
            </p>
            <div className="pt-2">
              <a
                href={`https://wa.me/${cleanWhatsApp}?text=${encodeURIComponent("আসসালামু আলাইকুম HAZENSHOP BD! আমি আপনাদের নতুন কালেকশন সম্পর্কে জানতে চাই।")}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs px-6 py-3.5 rounded-full shadow-card transition-all min-h-[44px]"
              >
                <MessageCircle className="w-4 h-4" />
                <span>হোয়াটসঅ্যাপে যোগাযোগ</span>
              </a>
            </div>
          </div>
        </section>
      )}

      {/* 5. TRUST BADGES */}
      <section className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8">
        <TrustBadges />
      </section>
    </div>
  );
}
