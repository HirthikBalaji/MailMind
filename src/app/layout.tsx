import type { Metadata, Viewport } from "next";
import "./globals.css";
import { QueryProvider } from "@/components/providers/query-provider";
import { PwaRegistrar } from "@/components/providers/pwa-registrar";

export const metadata: Metadata = {
  title: "MailMind — Your inbox, understood.",
  description:
    "AI-powered personal email intelligence for Gmail, built with privacy and clarity.",
  manifest: "/manifest.webmanifest",
  icons: {
    icon: "/icons/icon.svg",
    apple: "/icons/icon-192.svg",
  },
};

export const viewport: Viewport = {
  themeColor: "#ffffff",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-white text-[#1D1D1F] antialiased selection:bg-[#0071E3]/15 selection:text-[#0071E3]">
        <QueryProvider>
          <PwaRegistrar />
          {children}
        </QueryProvider>
      </body>
    </html>
  );
}
