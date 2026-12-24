import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { FocusRecovery } from "@/components/focus-recovery";
import { OfflinePages } from "@/components/offline-pages";
import { AuthProvider } from "@/lib/auth-context";
import { LocalDataProvider } from "@/lib/local/context";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: { default: "TaPS · AI Task Prioritization", template: "%s · TaPS" },
  description: "Capture tasks in plain language and let TaPS prioritize them.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col">
        <AuthProvider>
          <LocalDataProvider>{children}</LocalDataProvider>
        </AuthProvider>
        <FocusRecovery />
        <OfflinePages />
      </body>
    </html>
  );
}
