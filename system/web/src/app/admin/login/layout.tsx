import type { Metadata } from "next";

export const metadata: Metadata = { title: "Administrator sign-in" };

export default function Layout({ children }: LayoutProps<"/admin/login">) {
  return children;
}
