import type { Metadata } from "next";

export const metadata: Metadata = { title: { default: "Administration", template: "%s · BMO administration" } };

export default function Layout({ children }: LayoutProps<"/admin">) {
  return children;
}
