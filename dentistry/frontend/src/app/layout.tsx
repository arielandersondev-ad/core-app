import type { Metadata, Viewport } from "next";
import { Inter, Work_Sans, DM_Mono } from "next/font/google";
import { DevPersonaSwitcherServer } from "@/features/dev-auth/components/DevPersonaSwitcherServer";
import Script from "next/script";
import { THEME_INIT_SCRIPT } from "@app/ui/theme";
import { ThemeDecorations } from "@app/ui/theme-decorations";
import { PRODUCT_DESCRIPTION, PRODUCT_NAME } from "@/shared/brand/brand";
import "./globals.css";

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
});

const workSans = Work_Sans({
  variable: "--font-work-sans",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700", "800"],
});

const dmMono = DM_Mono({
  variable: "--font-dm-mono",
  subsets: ["latin"],
  weight: ["400", "500"],
});

/* viewport-fit=cover: las barras del shell respetan las áreas seguras (env(safe-area-inset-*)). */
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export const metadata: Metadata = {
  title: PRODUCT_NAME,
  description: PRODUCT_DESCRIPTION,
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html
      lang="es"
      suppressHydrationWarning
      className={`${inter.variable} ${workSans.variable} ${dmMono.variable} h-full antialiased`}
    >
      <Script id="theme-init" strategy="beforeInteractive" dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      <body className="h-full flex flex-col overflow-hidden">
        {children}
        <DevPersonaSwitcherServer />
        <ThemeDecorations />
      </body>
    </html>
  );
}
