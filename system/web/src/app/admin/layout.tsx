import type { Metadata } from "next";

export const metadata: Metadata = { title: { default: "Administration", template: "%s · TaPS administration" } };

export default function Layout({ children }: LayoutProps<"/admin">) {
  return children;
}
