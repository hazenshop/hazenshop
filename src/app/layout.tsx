import type { Metadata } from "next";
import { Outfit, Plus_Jakarta_Sans } from "next/font/google";
import "./globals.css";
import { CartProvider } from "@/context/CartContext";
import { ToastProvider } from "@/context/ToastContext";
import StorefrontShell from "@/components/layout/StorefrontShell";
import FacebookPixel from "@/components/analytics/FacebookPixel";
import GoogleTagManager from "@/components/analytics/GoogleTagManager";
import GoogleAnalytics from "@/components/analytics/GoogleAnalytics";
import { getCachedCategories, getCachedSettings, toPublicSettings } from "@/lib/queries";

const outfit = Outfit({
  subsets: ["latin"],
  variable: "--font-outfit",
  display: "swap",
  weight: ["500", "600", "700", "800"],
});

const plusJakarta = Plus_Jakarta_Sans({
  subsets: ["latin"],
  variable: "--font-plus-jakarta",
  display: "swap",
  weight: ["400", "500", "600", "700"],
});

export async function generateMetadata(): Promise<Metadata> {
  const settings = await getCachedSettings();
  return {
    metadataBase: new URL("https://hazenshopbd.com"),
    title: {
      template: "%s | HAZENSHOP BD (hazenshopbd.com)",
      default: settings.seoTitle || "HAZENSHOP BD (hazenshopbd.com) — Luxury Bedsheets & Window Curtains in Bangladesh",
    },
    description:
      settings.seoDescription ||
      "Order 100% Egyptian Cotton Bed Sheets, Quilts & Comforter Sets with Cash on Delivery across Bangladesh.",
    keywords: settings.seoKeywords,
    openGraph: {
      title: settings.seoTitle,
      description: settings.seoDescription,
      images: ["/logo.jpg"],
    },
    icons: {
      icon: "/logo.jpg",
      apple: "/logo.jpg",
    },
  };
}

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const [settings, categories] = await Promise.all([
    getCachedSettings(),
    getCachedCategories(),
  ]);

  return (
    <html lang="en" className={`${outfit.variable} ${plusJakarta.variable} scroll-smooth`}>
      <head>
        {/* GA4 Data Layer Initialization if GA or GTM is active */}
        {(settings.googleTagManagerId?.trim() || settings.googleAnalyticsId?.trim()) ? (
          <script
            id="ga4-datalayer-init"
            dangerouslySetInnerHTML={{
              __html: `window.dataLayer = window.dataLayer || [];`,
            }}
          />
        ) : null}
        <link rel="preconnect" href="https://res.cloudinary.com" />
        <link rel="dns-prefetch" href="https://res.cloudinary.com" />
        <link rel="preconnect" href="https://images.unsplash.com" />
        <link rel="dns-prefetch" href="https://images.unsplash.com" />
        <link rel="icon" href="/logo.jpg" type="image/jpeg" />
        <link rel="apple-touch-icon" href="/logo.jpg" />
      </head>
      <body className="antialiased min-h-screen bg-slate-900 selection:bg-brand-500 selection:text-brand-dark">
        {settings.googleTagManagerId?.trim() ? (
          <GoogleTagManager gtmId={settings.googleTagManagerId.trim()} />
        ) : null}
        {settings.googleAnalyticsId?.trim() ? (
          <GoogleAnalytics gaId={settings.googleAnalyticsId.trim()} />
        ) : null}
        {settings.facebookPixelId?.trim() ? (
          <FacebookPixel
            pixelId={settings.facebookPixelId.trim()}
            testEventCode={settings.facebookTestEventCode?.trim() || undefined}
          />
        ) : null}
        <CartProvider>
          <ToastProvider>
            <StorefrontShell settings={toPublicSettings(settings)} categories={categories}>
              {children}
            </StorefrontShell>
          </ToastProvider>
        </CartProvider>
      </body>
    </html>
  );
}
