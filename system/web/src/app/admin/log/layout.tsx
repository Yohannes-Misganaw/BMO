import type { Metadata } from "next";

export const metadata: Metadata = { title: "Activity log" };

export default function Layout({ children }: LayoutProps<"/admin/log">) {
  return children;
}
