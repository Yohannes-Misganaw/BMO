"use client";

import { InsightsBoard } from "@/components/insights/insights-board";
import { SignedInPage } from "@/components/signed-in-page";

export default function InsightsPage() {
  return <SignedInPage scene="home">{(user) => <InsightsBoard key={user.id} />}</SignedInPage>;
}
