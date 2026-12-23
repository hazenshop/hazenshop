import React from "react";
import { notFound } from "next/navigation";
import { Metadata } from "next";
import {
  getCachedProductBySlug,
  getCachedProducts,
  getCachedSettings,
  toPublicSettings,
} from "@/lib/queries";
import ProductDetailClient from "@/components/product/ProductDetailClient";

export const revalidate = 3600;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const product = await getCachedProductBySlug(slug);
  if (!product) {
    return { title: "Product Not Found" };
  }

  return {
    title: product.seoTitle || product.name,
    description: product.seoDescription || product.shortDescription,
    openGraph: {
      title: product.name,
      description: product.shortDescription,
      images: product.images.length > 0 ? [product.images[0]] : ["/logo.jpg"],
    },
  };
}

export default async function ProductDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const [product, settings, allProducts] = await Promise.all([
    getCachedProductBySlug(slug),
    getCachedSettings(),
    getCachedProducts(),
  ]);

  if (!product) {
    notFound();
  }

  const relatedProducts = allProducts
    .filter((p) => p.category === product.category && p.id !== product.id)
    .slice(0, 4);

  // Google Merchant / Schema.org Product Structured Data
  const jsonLd = {
    "@context": "https://schema.org/",
    "@type": "Product",
    name: product.name,
    image: product.images && product.images.length > 0 ? product.images : ["https://hazenshopbd.com/logo.jpg"],
    description: product.shortDescription || product.description,
    sku: product.sku || product.id,
    productID: product.sku || product.id,
    mpn: product.sku || product.id,
    brand: {
      "@type": "Brand",
      name: "HAZENSHOP BD",
    },
    offers: {
      "@type": "Offer",
      url: `https://hazenshopbd.com/products/${product.slug}`,
      priceCurrency: "BDT",
      price: product.salePrice ?? product.price,
      priceValidUntil: "2027-12-31",
      itemCondition: "https://schema.org/NewCondition",
      availability: product.stock > 0 ? "https://schema.org/InStock" : "https://schema.org/OutOfStock",
      seller: {
        "@type": "Organization",
        name: "HAZENSHOP BD",
      },
    },
  };

  const defaultVariant =
    product.variants && product.variants.length > 0 ? product.variants[0] : undefined;
  const unitPrice = defaultVariant
    ? (defaultVariant.salePrice ?? defaultVariant.price)
    : (product.salePrice ?? product.price);
  const itemId = defaultVariant?.sku || product.sku || defaultVariant?.id || product.id;

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />
      {/* GA4 Ecommerce view_item Data Layer Event */}
      <script
        id="ga4-view-item"
        dangerouslySetInnerHTML={{
          __html: `
            window.dataLayer = window.dataLayer || [];
            window.dataLayer.push({ 'ecommerce': null });
            window.dataLayer.push({
              'event': 'view_item',
              'ecommerce': {
                'currency': 'BDT',
                'value': ${Number(unitPrice)},
                'items': [{
                  'item_id': ${JSON.stringify(String(itemId))},
                  'item_name': ${JSON.stringify(product.name)},
                  'price': ${Number(unitPrice)},
                  'quantity': 1
                }]
              }
            });
            window._ga4_last_view_item = ${JSON.stringify(String(itemId))};
          `,
        }}
      />
      <ProductDetailClient
        product={product}
        settings={toPublicSettings(settings)}
        relatedProducts={relatedProducts}
      />
    </>
  );
}
