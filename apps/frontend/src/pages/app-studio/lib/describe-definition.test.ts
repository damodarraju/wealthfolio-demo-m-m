import { describe, expect, it } from "vitest";

import { describeApplied } from "./describe-definition";
import { SUMMARY_ONLY, WITH_BREAKDOWN } from "./eval-fixtures";

describe("describeApplied", () => {
  it("describes a newly built tool with the slider value that was saved", () => {
    expect(describeApplied(null, SUMMARY_ONLY, { before: null, after: 10 })).toBe(
      "Built “Equity stress test”. It starts at a 10% equity decline (slider 0–50%) and shows the loss summary.",
    );
  });

  it("names only what changed and mentions the slider only as it is", () => {
    expect(describeApplied(SUMMARY_ONLY, WITH_BREAKDOWN, { before: 20, after: 20 })).toBe(
      "Updated “Equity stress test”. Added a breakdown by holding. Your slider position is unchanged.",
    );
    expect(describeApplied(SUMMARY_ONLY, WITH_BREAKDOWN, { before: 20, after: 25 })).toBe(
      "Updated “Equity stress test”. Added a breakdown by holding. The slider is now at 25%.",
    );
  });

  it("says so when nothing changed", () => {
    expect(describeApplied(SUMMARY_ONLY, SUMMARY_ONLY, { before: 10, after: 10 })).toBe(
      "No change was needed to “Equity stress test”.",
    );
  });
});
