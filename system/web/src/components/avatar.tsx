"use client";

import Image from "next/image";
import { useEffect, useState } from "react";
import { apiBlob } from "@/lib/api";
import type { User } from "@/lib/types";

export function Avatar({ user, size }: { user: User; size: number }) {
  const [picture, setPicture] = useState<{ version: string; url: string } | null>(null);
  const version = user.avatarUpdatedAt;

  useEffect(() => {
    if (!version) return;
    let active = true;
    let url: string | null = null;
    apiBlob("/api/auth/me/avatar")
      .then((blob) => {
        if (!active) return;
        url = URL.createObjectURL(blob);
        setPicture({ version, url });
      })
      .catch(() => undefined);
    return () => {
      active = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [version]);

  if (picture && picture.version === version) {
    return (
      <Image
        unoptimized
        src={picture.url}
        alt=""
        width={size}
        height={size}
        className="rounded-full object-cover"
        style={{ width: size, height: size }}
      />
    );
  }
  return (
    <span
      aria-hidden
      className="flex items-center justify-center rounded-full bg-indigo-100 font-semibold text-indigo-700"
      style={{ width: size, height: size, fontSize: size * 0.4 }}
    >
      {(user.displayName ?? user.username).charAt(0).toUpperCase()}
    </span>
  );
}
