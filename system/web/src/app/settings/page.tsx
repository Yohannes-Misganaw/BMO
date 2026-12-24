"use client";

import { NotificationSettings } from "@/components/notification-settings";
import { SignedInPage } from "@/components/signed-in-page";

export default function SettingsPage() {
  return <SignedInPage title="Notification settings">{() => <NotificationSettings />}</SignedInPage>;
}
