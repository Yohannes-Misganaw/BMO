import type { Metadata } from "next";

export const metadata: Metadata = { title: "Insights" };

export default function Layout({ children }: LayoutProps<"/insights">) {
  return children;
}
