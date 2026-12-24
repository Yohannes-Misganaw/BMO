import type { Metadata } from "next";

export const metadata: Metadata = { title: "Account" };

export default function Layout({ children }: LayoutProps<"/account">) {
  return children;
}
