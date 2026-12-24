"use client";

import { HomeBoard } from "@/components/home/home-board";
import { SignedInPage } from "@/components/signed-in-page";

export default function HomePage() {
  return <SignedInPage scene="home">{(user) => <HomeBoard key={user.id} user={user} />}</SignedInPage>;
}
