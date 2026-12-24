"use client";

import { StatsPanel } from "@/components/insights/stats-panel";
import { WeeklyPanel } from "@/components/insights/weekly-panel";
import { SignedInPage } from "@/components/signed-in-page";

export default function InsightsPage() {
  return (
    <SignedInPage title="Insights">
      {() => (
        <div className="space-y-6">
          <WeeklyPanel />
          <StatsPanel />
        </div>
      )}
    </SignedInPage>
  );
}
