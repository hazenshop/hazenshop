"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { Product } from "@/lib/types";
import ProductCard from "./ProductCard";

export interface ProductSection {
  id: string;
  badge: string;
  subtitle?: string;
  title: string;
  variant?: "flash" | "default";
  products: Product[];
}

interface InfiniteProductFeedProps {
  products?: Product[];
  sections?: ProductSection[];
  batchSize?: number;
}

export default function InfiniteProductFeed({
  products,
  sections,
  batchSize = 12,
}: InfiniteProductFeedProps) {
  const totalCount = useMemo(() => {
    if (sections) return sections.reduce((sum, s) => sum + s.products.length, 0);
    return products?.length || 0;
  }, [products, sections]);

  const feedKey = useMemo(() => {
    if (sections) return sections.map((s) => `${s.id}:${s.products.length}`).join("|");
    return `${products?.length || 0}:${(products || []).slice(0, 4).map((p) => p.id).join(",")}`;
  }, [products, sections]);

  const [visibleCount, setVisibleCount] = useState(batchSize);
  const sentinelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setVisibleCount(batchSize);
  }, [feedKey, batchSize]);

  const hasMore = visibleCount < totalCount;

  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || !hasMore) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setVisibleCount((prev) => Math.min(totalCount, prev + batchSize));
        }
      },
      { rootMargin: "600px 0px" }
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, [hasMore, visibleCount, totalCount, batchSize]);

  if (sections) {
    let remaining = visibleCount;
    let renderOrder = 0;

    return (
      <>
        {sections.map((section) => {
          if (remaining <= 0 || section.products.length === 0) return null;
          const slice = section.products.slice(0, remaining);
          remaining -= slice.length;

          if (section.variant === "flash") {
            return (
              <section key={section.id} className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8">
                <div className="bg-white rounded-3xl p-4 sm:p-8 border border-black/[0.06] shadow-subtle space-y-4">
                  <div className="pb-3 border-b border-slate-100 space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="bg-brand-maroon-700 text-white text-[9px] font-extrabold uppercase tracking-widest px-2.5 py-0.5 rounded-full">
                        {section.badge}
                      </span>
                      {section.subtitle && (
                        <span className="text-xs text-brand-maroon-700 font-medium">
                          {section.subtitle}
                        </span>
                      )}
                    </div>
                    <h2 className="font-heading text-xl sm:text-2xl font-extrabold text-slate-900 tracking-tight">
                      {section.title}
                    </h2>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-6">
                    {slice.map((product) => (
                      <ProductCard key={product.id} product={product} loadOrder={renderOrder++} />
                    ))}
                  </div>
                </div>
              </section>
            );
          }

          return (
            <section key={section.id} className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8">
              <div className="mb-4 sm:mb-6 pb-3 border-b border-black/[0.05]">
                <span className="text-[10px] font-bold uppercase text-brand-maroon-700 tracking-widest block mb-1">
                  {section.badge}
                </span>
                <h2 className="font-heading text-xl sm:text-2xl font-extrabold text-slate-900 tracking-tight">
                  {section.title}
                </h2>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-6">
                {slice.map((product) => (
                  <ProductCard key={product.id} product={product} loadOrder={renderOrder++} />
                ))}
              </div>
            </section>
          );
        })}

        {hasMore && (
          <div ref={sentinelRef} className="flex justify-center py-4">
            <button
              type="button"
              onClick={() => setVisibleCount((prev) => Math.min(totalCount, prev + batchSize))}
              className="px-5 py-2.5 rounded-full bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 text-xs font-bold shadow-subtle transition-colors"
            >
              আরও পণ্য দেখুন ({totalCount - visibleCount}+)
            </button>
          </div>
        )}
      </>
    );
  }

  const visibleProducts = (products || []).slice(0, visibleCount);

  return (
    <>
      <div className="grid grid-cols-2 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-6">
        {visibleProducts.map((product, idx) => (
          <ProductCard key={product.id} product={product} loadOrder={idx} />
        ))}
      </div>

      {hasMore && (
        <div ref={sentinelRef} className="flex justify-center pt-6">
          <button
            type="button"
            onClick={() => setVisibleCount((prev) => Math.min(totalCount, prev + batchSize))}
            className="px-5 py-2.5 rounded-full bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 text-xs font-bold shadow-subtle transition-colors"
          >
            আরও পণ্য দেখুন ({totalCount - visibleCount}+)
          </button>
        </div>
      )}
    </>
  );
}
