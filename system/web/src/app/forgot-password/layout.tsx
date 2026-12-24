import type { Metadata } from "next";

export const metadata: Metadata = { title: "Forgot your password?" };

export default function Layout({ children }: LayoutProps<"/forgot-password">) {
  return children;
}
