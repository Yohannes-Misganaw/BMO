import { describe, expect, it } from "vitest";
import { duePhrase, reminderMessage } from "../src/modules/notifications/wording.js";

const at = new Date("2026-12-09T07:00:00Z");
const tz = "Africa/Addis_Ababa";

describe("duePhrase", () => {
  it.each([
    ["2026-12-09T14:00:00Z", "due today at 5:00 PM"],
    ["2026-12-10T06:00:00Z", "due tomorrow at 9:00 AM"],
    ["2026-12-11T14:00:00Z", "due Friday at 5:00 PM"],
    ["2026-12-15T14:00:00Z", "due Tuesday at 5:00 PM"],
    ["2026-12-16T05:00:00Z", "due Wed, Dec 16 at 8:00 AM"],
    ["2027-01-20T05:00:00Z", "due Wed, Jan 20, 2027 at 8:00 AM"],
    ["2026-12-09T05:00:00Z", "overdue since 8:00 AM today"],
    ["2026-12-08T09:00:00Z", "overdue since yesterday"],
    ["2026-12-03T09:00:00Z", "overdue since Thursday"],
    ["2026-12-02T09:00:00Z", "overdue since Wed, Dec 2"],
  ])("describes %s from 10:00 local time", (due, expected) => {
    expect(duePhrase(new Date(due), at, tz)).toBe(expected);
  });

  it("uses the local calendar day, not the UTC one", () => {
    expect(duePhrase(new Date("2026-12-09T22:30:00Z"), new Date("2026-12-09T20:00:00Z"), tz)).toBe(
      "due tomorrow at 1:30 AM",
    );
  });

  it("treats a deadline in the repeated fall-back hour as passed by the instant, not the clock", () => {
    expect(
      duePhrase(new Date("2026-11-01T05:45:00Z"), new Date("2026-11-01T06:40:00Z"), "America/New_York"),
    ).toBe("overdue since 1:45 AM today");
  });
});

describe("reminderMessage", () => {
  it("adds guidance after the deadline sentence", () => {
    expect(reminderMessage("Lab report", new Date("2026-12-09T14:00:00Z"), at, tz, "Start with the data.")).toBe(
      "“Lab report” is due today at 5:00 PM. Start with the data.",
    );
    expect(reminderMessage("Lab report", new Date("2026-12-09T14:00:00Z"), at, tz, null)).toBe(
      "“Lab report” is due today at 5:00 PM.",
    );
  });
});
