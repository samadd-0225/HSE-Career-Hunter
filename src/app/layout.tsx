import type { Metadata, Viewport } from "next";
import { Plus_Jakarta_Sans } from "next/font/google";
import { Toaster } from "@/components/ui/sonner";
import "./globals.css";

const jakarta = Plus_Jakarta_Sans({
  variable: "--font-jakarta",
  subsets: ["latin"],
  weight: ["400", "600", "700", "800"],
});

export const metadata: Metadata = {
  title: { default: "HSE Career Hunter", template: "%s · HSE Career Hunter" },
  description: "Discover. Analyse. Apply. Track. Personal HSE, EHS and sustainability job hunting.",
  applicationName: "HSE Career Hunter",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  themeColor: "#0B1426",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en-GB" className={`${jakarta.variable} h-full`}>
      <body className="min-h-full font-sans">
        {children}
        <Toaster richColors position="top-right" />
      </body>
    </html>
  );
}
