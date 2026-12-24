import type { Metadata } from "next";

export const metadata: Metadata = { title: "Set a new password" };

export default function Layout({ children }: LayoutProps<"/reset-password">) {
  return children;
}
