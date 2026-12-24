"use client";

import { CategoriesPanel } from "@/components/categories-panel";
import { NotificationSettings } from "@/components/notification-settings";
import { SignedInPage } from "@/components/signed-in-page";

export default function SettingsPage() {
  return (
    <SignedInPage title="Settings">
      {() => (
        <div className="space-y-6">
          <CategoriesPanel />
          <NotificationSettings />
        </div>
      )}
    </SignedInPage>
  );
}
