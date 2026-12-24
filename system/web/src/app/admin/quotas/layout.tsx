import type { Metadata } from "next";

export const metadata: Metadata = { title: "AI quotas" };

export default function Layout({ children }: LayoutProps<"/admin/quotas">) {
  return children;
}
