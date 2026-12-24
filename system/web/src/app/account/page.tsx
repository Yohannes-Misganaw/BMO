"use client";

import { DataPanel } from "@/components/account/data-panel";
import { DeletePanel } from "@/components/account/delete-panel";
import { ProfilePanel } from "@/components/account/profile-panel";
import { SessionsPanel } from "@/components/account/sessions-panel";
import { SignedInPage } from "@/components/signed-in-page";

export default function AccountPage() {
  return (
    <SignedInPage title="Account">
      {(user) => (
        <div className="space-y-6">
          <ProfilePanel user={user} />
          <SessionsPanel />
          <DataPanel />
          <DeletePanel />
        </div>
      )}
    </SignedInPage>
  );
}
