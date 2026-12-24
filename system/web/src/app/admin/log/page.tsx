"use client";

import { ActionsPanel } from "@/components/admin/actions-panel";
import { AdminPage } from "@/components/admin/admin-page";

export default function AdminLogPage() {
  return (
    <AdminPage title="Activity log">
      <ActionsPanel />
    </AdminPage>
  );
}
