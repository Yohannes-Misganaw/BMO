import type { Metadata } from "next";

export const metadata: Metadata = { title: "Users" };

export default function Layout({ children }: LayoutProps<"/admin/users">) {
  return children;
}
