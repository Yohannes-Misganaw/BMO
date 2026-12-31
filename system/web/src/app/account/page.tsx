"use client";

import { Logout01Icon } from "@hugeicons/core-free-icons";
import { useRouter } from "next/navigation";
import { DataPanel } from "@/components/account/data-panel";
import { DeletePanel } from "@/components/account/delete-panel";
import { ProfilePanel } from "@/components/account/profile-panel";
import { SessionsPanel } from "@/components/account/sessions-panel";
import { Avatar } from "@/components/avatar";
import { Icon } from "@/components/icon";
import { SignedInPage } from "@/components/signed-in-page";
import { headingClass, secondaryButton } from "@/components/ui";
import { useAuth } from "@/lib/auth-context";
import type { User } from "@/lib/types";

function AccountBoard({ user }: { user: User }) {
  const { logout } = useAuth();
  const router = useRouter();
  return (
    <>
      <div className="flex flex-wrap items-center gap-x-4.5 gap-y-3 px-1">
        <Avatar user={user} size={72} />
        <div className="min-w-0 flex-1 basis-48">
          <h1 className={`${headingClass} break-words`}>{user.displayName ?? user.username}</h1>
          <p className="mt-1 break-words text-ink-2">{user.email}</p>
        </div>
        <button
          type="button"
          className={secondaryButton}
          onClick={() => void logout().then((done) => done && router.replace("/login"))}
        >
          <Icon icon={Logout01Icon} size={16} aria-hidden />
          Sign out
        </button>
      </div>
      <div className="grid min-w-0 flex-1 items-start gap-5 lg:grid-cols-[1.2fr_1fr]">
        <ProfilePanel user={user} />
        <div className="flex min-w-0 flex-col gap-5">
          <SessionsPanel />
          <DataPanel />
          <DeletePanel />
        </div>
      </div>
    </>
  );
}

export default function AccountPage() {
  return <SignedInPage scene="calm">{(user) => <AccountBoard key={user.id} user={user} />}</SignedInPage>;
}
