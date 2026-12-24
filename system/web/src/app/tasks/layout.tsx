import type { Metadata } from "next";

export const metadata: Metadata = { title: "Tasks" };

export default function Layout({ children }: LayoutProps<"/tasks">) {
  return children;
}
