import { getLocale, getMessages } from "next-intl/server";
import "./design-system.css";
import "./globals.css";
import "./themes.css";
import { Providers } from "@/components/Providers";
import { SiteSettingsProvider } from "@/hooks/useSiteSettings";
import { ToastContainer } from "@/components/Toast";
import AppShell from "@/components/AppShell";
import Footer from "@/components/Footer";
import BackToTop from "@/components/BackToTop";
import CreateFAB from "@/components/CreateFAB";
import CommandPalette from "@/components/CommandPalette";
import { QuickCreateProvider } from "@/components/QuickCreateModal";
import BottomNav from "@/components/BottomNav";
import FeedPrefsManager from "@/components/FeedPrefsManager";
import ServiceWorkerRegister from "@/components/ServiceWorkerRegister";
import InstallPrompt from "@/components/InstallPrompt";
import UpdatePrompt from "@/components/UpdatePrompt";
import PushPrompt from "@/components/PushPrompt";
import LocaleProvider from "@/components/LocaleProvider";
import { WebSiteLD, OrganizationLD } from "@/components/JSONLD";
import { Analytics } from "@vercel/analytics/next";

const OG_LOCALE_MAP: Record<string, string> = {
  en: "en_US",
  es: "es_ES",
  fr: "fr_FR",
  pt: "pt_BR",
  it: "it_IT",
  ru: "ru_RU",
  de: "de_DE",
  hi: "hi_IN",
  ja: "ja_JP",
  zh: "zh_CN",
  ar: "ar_SA",
  ko: "ko_KR",
  nl: "nl_NL",
  pl: "pl_PL",
  sv: "sv_SE",
  tr: "tr_TR",
};

export async function generateMetadata() {
  const locale = await getLocale();
  const messages = await getMessages();

  return {
    metadataBase: new URL('https://xistrymemz.xyz'),
    title: messages.layout?.title || "XistrYmemZ - Promote Your Work, Book & Sell | Community Directory",
    description: messages.layout?.description || "A community directory to promote your work: share photos, blogs and podcasts, book appointments, take orders, sell event tickets and get paid directly. No platform cuts.",
    icons: [
      { rel: "icon", url: "/favicon.ico" },
      { rel: "icon", type: "image/png", url: "/favicon.png" },
    ],
    appleWebApp: {
      capable: true,
      statusBarStyle: "default",
      title: "XistrYmemZ",
    },
    manifest: "/manifest.json",
    openGraph: {
      title: messages.layout?.title || "XistrYmemZ - Promote Your Work, Book & Sell | Community Directory",
      description: messages.layout?.description || "A community directory to promote your work: share photos, blogs and podcasts, book appointments, take orders, sell event tickets and get paid directly. No platform cuts.",
      type: "website",
      siteName: "XistrYmemZ",
      locale: OG_LOCALE_MAP[locale] || "en_US",
      images: [{ url: "/logo.png", width: 512, height: 512, alt: "XistrYmemZ" }],
    },
    twitter: {
      card: "summary_large_image",
      title: messages.layout?.title || "XistrYmemZ - Promote Your Work, Book & Sell | Community Directory",
      description: messages.layout?.description || "A community directory to promote your work: share photos, blogs and podcasts, book appointments, take orders, sell event tickets and get paid directly. No platform cuts.",
      images: ["/logo.png"],
    },
    keywords: ["collaborative planning", "community platform", "project management", "private money payments", "business platform", "local marketplace", "community boards"],
    robots: { index: true, follow: true },
    alternates: {
      types: {
        'application/rss+xml': '/feed.xml',
      },
    },
  };
}

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const locale = await getLocale();
  const messages = await getMessages();

  return (
    // NOTE: dir is pinned to LTR. The CSS is LTR-only, so letting the browser
    // infer direction from `lang` (e.g. ar) flips the whole document and breaks
    // authoring surfaces. Arabic (and future RTL-locale) *content* still renders
    // correctly via the Unicode bidi algorithm; the editor and rich-text bodies
    // use dir="auto" / plaintext so authored text flows per-language.
    // A full mirrored-RTL chrome is a separate future pass.
    <html lang={locale} dir="ltr">
      <head>
        <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
        <meta name="theme-color" content="#0d0d0d" media="(prefers-color-scheme: dark)" />
        <meta name="theme-color" content="#ffffff" media="(prefers-color-scheme: light)" />
        <link rel="apple-touch-icon" sizes="180x180" href="/icons/apple-touch-icon.png" />
        <link rel="alternate" type="application/rss+xml" title="XistrYmemZ Feed" href="/feed.xml" />
        <link rel="sitemap" href="/sitemap.xml" />
        <WebSiteLD />
        <OrganizationLD />
      </head>
      <body>
        <Analytics />
        <ServiceWorkerRegister />
        <InstallPrompt />
        <UpdatePrompt />
        <LocaleProvider initialLocale={locale} initialMessages={messages}>
          <a href="#main-content" className="sr-only focus:not-sr-only">
            {messages.layout?.skipToContent || "Skip to main content"}
          </a>
          <Providers>
            <SiteSettingsProvider>
              <QuickCreateProvider>
                <AppShell>
                  {children}
                  <ToastContainer />
                  <FeedPrefsManager />
                  <CreateFAB />
                  <CommandPalette />
                  <BackToTop />
                </AppShell>
                <BottomNav />
                <PushPrompt />
                <Footer />
              </QuickCreateProvider>
            </SiteSettingsProvider>
          </Providers>
        </LocaleProvider>
      </body>
    </html>
  );
}
