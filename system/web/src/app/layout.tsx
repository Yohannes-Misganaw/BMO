import type { Metadata } from "next";
import { DM_Mono, Urbanist } from "next/font/google";
import { FocusRecovery } from "@/components/focus-recovery";
import { OfflinePages } from "@/components/offline-pages";
import { AuthProvider } from "@/lib/auth-context";
import { LocalDataProvider } from "@/lib/local/context";
import "./globals.css";

const urbanist = Urbanist({
  variable: "--font-urbanist",
  subsets: ["latin", "latin-ext"],
});

const dmMono = DM_Mono({
  variable: "--font-dm-mono",
  weight: ["400", "500"],
  subsets: ["latin", "latin-ext"],
});

export const metadata: Metadata = {
  title: { default: "TaPS · AI Task Prioritization", template: "%s · TaPS" },
  description: "Capture tasks in plain language and let TaPS prioritize them.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${urbanist.variable} ${dmMono.variable} h-full antialiased`}>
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
