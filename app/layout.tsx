import { isPreviewMode } from "@/lib/server/preview-policy";
import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { AppShell } from "@/components/app-shell";
import { THEME_BOOTSTRAP } from "@/lib/shared/workspace-theme";
import { MASK_BOOTSTRAP } from "@/lib/shared/workspace-mask";
import { PRIVACY_BOOTSTRAP } from "@/lib/shared/workspace-privacy";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

// Preview is selected at process startup, not when the shared bundle is built.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: {
    default: "FinanceOS",
    template: "%s · FinanceOS",
  },
  description: "Personal finance and investment dashboard.",
  manifest: "/manifest.webmanifest",
  applicationName: "FinanceOS",
  appleWebApp: {
    capable: true,
    title: "FinanceOS",
    statusBarStyle: "black-translucent",
  },
  icons: {
    icon: "/financeos-icon.svg",
    apple: "/financeos-icon.svg",
  },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="cs"
      suppressHydrationWarning
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <head><script dangerouslySetInnerHTML={{__html:PRIVACY_BOOTSTRAP+';'+MASK_BOOTSTRAP+';'+THEME_BOOTSTRAP}} /></head>
      <body className="min-h-full">
        <AppShell preview={isPreviewMode()}>{children}</AppShell>
      </body>
    </html>
  );
}
