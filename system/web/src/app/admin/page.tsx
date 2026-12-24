"use client";

import { AdminPage } from "@/components/admin/admin-page";
import { OverviewPanels } from "@/components/admin/overview-panels";

export default function AdminOverviewPage() {
  return (
    <AdminPage title="Overview">
      <OverviewPanels />
    </AdminPage>
  );
}
