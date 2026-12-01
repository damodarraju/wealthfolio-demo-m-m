import type { Holding } from "@/lib/types";

import type { StudioAppDefinition } from "./definition-schema";

/**
 * Synthetic data for the App Studio evals. No test here calls the model or
 * the server: model replies are stubbed and holdings come from this file.
 */

export function holding(partial: Partial<Holding> & { id: string }): Holding {
  return {
    holdingType: "security",
    accountId: "acc-synthetic",
    quantity: 1,
    localCurrency: "EUR",
    baseCurrency: "EUR",
    marketValue: { local: 0, base: 0 },
    weight: null,
    asOfDate: "2026-12-01",
    ...partial,
  } as Holding;
}

function equity(id: string, symbol: string, name: string, value: number): Holding {
  return holding({
    id,
    marketValue: { local: value, base: value },
    instrument: {
      id: `asset-${id}`,
      symbol,
      name,
      currency: "EUR",
      quoteMode: "MANUAL",
      instrumentType: "EQUITY",
    } as Holding["instrument"],
  });
}

/** €600 equities + €400 cash. Deliberately holds no NVIDIA. */
export const SYNTHETIC_HOLDINGS: Holding[] = [
  equity("eq-1", "DEMOEQ1", "Demo Equity One", 360),
  equity("eq-2", "DEMOEQ2", "Demo Equity Two", 240),
  holding({ id: "cash-1", holdingType: "cash", marketValue: { local: 400, base: 400 } }),
];

export const SUMMARY_ONLY: StudioAppDefinition = {
  version: 1,
  title: "Equity stress test",
  calculation: "equityShock",
  control: { initialPercent: 10, minPercent: 0, maxPercent: 50, stepPercent: 1 },
  views: [{ kind: "summary" }],
};

export const WITH_BREAKDOWN: StudioAppDefinition = {
  ...SUMMARY_ONLY,
  views: [{ kind: "summary" }, { kind: "holdingsBreakdown" }],
};
