"use client";

import { AdminPage } from "@/components/admin/admin-page";
import { QuotasPanel } from "@/components/admin/quotas-panel";

export default function AdminQuotasPage() {
  return (
    <AdminPage title="AI quotas">
      <QuotasPanel />
    </AdminPage>
  );
}
