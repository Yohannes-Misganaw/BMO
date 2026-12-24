"use client";

import { SettingsBoard } from "@/components/settings/settings-board";
import { SignedInPage } from "@/components/signed-in-page";

export default function SettingsPage() {
  return (
    <SignedInPage title="Settings" scene="calm">
      {(user) => <SettingsBoard key={user.id} />}
    </SignedInPage>
  );
}
