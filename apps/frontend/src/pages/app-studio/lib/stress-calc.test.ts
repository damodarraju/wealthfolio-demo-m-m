import { describe, expect, it } from "vitest";

import type { Holding } from "@/lib/types";
import { isEquityHolding, runEquityShock } from "./stress-calc";

/** Minimal holdings mirroring the synthetic demo fixture: €600 equities, €400 cash. */
function holding(partial: Partial<Holding> & { id: string }): Holding {
  return {
    holdingType: "security",
    accountId: "acc-1",
    quantity: 1,
    localCurrency: "EUR",
    baseCurrency: "EUR",
    marketValue: { local: 0, base: 0 },
    weight: null,
    asOfDate: "2026-12-01",
    ...partial,
  } as Holding;
}

const FIXTURE: Holding[] = [
  holding({
    id: "eq-1",
    marketValue: { local: 360, base: 360 },
    instrument: {
      id: "a1",
      symbol: "DEMOEQ1",
      currency: "EUR",
      quoteMode: "MANUAL",
      instrumentType: "EQUITY",
    },
  }),
  holding({
    id: "eq-2",
    marketValue: { local: 240, base: 240 },
    instrument: {
      id: "a2",
      symbol: "DEMOEQ2",
      currency: "EUR",
      quoteMode: "MANUAL",
      instrumentType: "EQUITY",
    },
  }),
  holding({
    id: "cash-1",
    holdingType: "cash",
    marketValue: { local: 400, base: 400 },
  }),
];

describe("runEquityShock", () => {
  it("computes a €60 loss and €940 projection at a 10% shock", () => {
    const result = runEquityShock(FIXTURE, 10);
    expect(result.totalCurrentValue).toBeCloseTo(1000);
    expect(result.equityCurrentValue).toBeCloseTo(600);
    expect(result.estimatedLoss).toBeCloseTo(60);
    expect(result.projectedValue).toBeCloseTo(940);
    expect(result.baseCurrency).toBe("EUR");
  });

  it("computes a €120 loss and €880 projection at a 20% shock", () => {
    const result = runEquityShock(FIXTURE, 20);
    expect(result.estimatedLoss).toBeCloseTo(120);
    expect(result.projectedValue).toBeCloseTo(880);
  });

  it("per-holding changes reconcile with the total loss", () => {
    const result = runEquityShock(FIXTURE, 20);
    const rowLoss = result.holdings.reduce((sum, h) => sum - h.estimatedChange, 0);
    expect(rowLoss).toBeCloseTo(result.estimatedLoss);
    expect(result.holdings.find((h) => h.id === "eq-1")?.estimatedChange).toBeCloseTo(-72);
    expect(result.holdings.find((h) => h.id === "eq-2")?.estimatedChange).toBeCloseTo(-48);
    expect(result.holdings.find((h) => h.id === "cash-1")?.estimatedChange).toBe(0);
  });

  it("holds non-equity values constant", () => {
    const result = runEquityShock(FIXTURE, 50);
    const cash = result.holdings.find((h) => h.id === "cash-1");
    expect(cash?.projectedValue).toBeCloseTo(400);
  });

  it("a 0% shock changes nothing", () => {
    const result = runEquityShock(FIXTURE, 0);
    expect(result.estimatedLoss).toBeCloseTo(0);
    expect(result.projectedValue).toBeCloseTo(1000);
  });

  it("handles an empty portfolio", () => {
    const result = runEquityShock([], 10);
    expect(result.totalCurrentValue).toBe(0);
    expect(result.estimatedLoss).toBe(0);
    expect(result.holdings).toHaveLength(0);
  });
});

describe("isEquityHolding", () => {
  it("uses the instrument type when present", () => {
    expect(
      isEquityHolding(
        holding({
          id: "bond",
          instrument: {
            id: "b",
            symbol: "BND",
            currency: "EUR",
            quoteMode: "MANUAL",
            instrumentType: "BOND",
          },
        }),
      ),
    ).toBe(false);
  });

  it("falls back to INVESTMENT asset kind for manual assets", () => {
    expect(isEquityHolding(holding({ id: "man", assetKind: "INVESTMENT" }))).toBe(true);
    expect(isEquityHolding(holding({ id: "prop", assetKind: "PROPERTY" }))).toBe(false);
  });

  it("never shocks cash", () => {
    expect(isEquityHolding(holding({ id: "c", holdingType: "cash" }))).toBe(false);
  });
});
