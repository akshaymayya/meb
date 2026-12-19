import type { Metadata } from "next";
import { Geist_Mono } from "next/font/google";
import localFont from "next/font/local";
import "./globals.css";

const switzer = localFont({
  src: [
    { path: "./fonts/switzer/Switzer-Regular.otf", weight: "400", style: "normal" },
    { path: "./fonts/switzer/Switzer-Italic.otf", weight: "400", style: "italic" },
    { path: "./fonts/switzer/Switzer-Medium.otf", weight: "500", style: "normal" },
    { path: "./fonts/switzer/Switzer-Semibold.otf", weight: "600", style: "normal" },
    { path: "./fonts/switzer/Switzer-Bold.otf", weight: "700", style: "normal" },
  ],
  variable: "--font-sans",
  display: "swap",
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "MEBUS — Connected Transport & Parcel Operations",
  description:
    "Multi-tenant operations platform for Indian bus operators: fleet, crew dispatch, compliance, reconciliation, spare-parts inventory, and optional parcel logistics.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${switzer.variable} ${geistMono.variable}`}>
      <body
        className="font-sans antialiased bg-[#f5f5f5] text-[#202020]"
        suppressHydrationWarning
      >
        {children}
      </body>
    </html>
  );
}
