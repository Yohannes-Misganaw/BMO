"use client";

import { AdminPage } from "@/components/admin/admin-page";
import { UsersPanel } from "@/components/admin/users-panel";

export default function AdminUsersPage() {
  return (
    <AdminPage title="Users">
      <UsersPanel />
    </AdminPage>
  );
}
