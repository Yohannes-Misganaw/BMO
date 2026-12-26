import { expect, it } from "vitest";
import { describeDevice } from "@/lib/format";

it("names the app on a device, including sessions from before it was renamed", () => {
  expect(describeDevice("BMO/0.1 (Android 16)")).toBe("BMO app on Android");
  expect(describeDevice("TaPS/0.1 (Android 16)")).toBe("BMO app on Android");
  expect(describeDevice("curl/8.0")).toBe("curl/8.0");
});
