import { AssetKind, HoldingType } from "@/lib/constants";
import type { Holding } from "@/lib/types";

/**
 * Deterministic equity-shock calculation. Applies the shock to holdings
 * Wealthfolio classifies as equities and holds every other value constant.
 * All amounts use `marketValue.base`, i.e. the portfolio's display currency —
 * the same values the Holdings page renders.
 */

export interface StressedHolding {
  id: string;
  /** Symbol, or the currency for cash. Always taken from the holding. */
  label: string;
  /** Instrument name from the holding, when it has one besides the symbol. */
  name?: string;
  isEquity: boolean;
  currentValue: number;
  estimatedChange: number;
  projectedValue: number;
}

export interface StressResult {
  baseCurrency: string;
  shockPercent: number;
  totalCurrentValue: number;
  equityCurrentValue: number;
  estimatedLoss: number;
  projectedValue: number;
  holdings: StressedHolding[];
}

/**
 * A holding participates in the shock when Wealthfolio classifies it as an
 * equity instrument. Securities without a market instrument type fall back to
 * the INVESTMENT asset kind (manual assets), matching how the Holdings page
 * groups them. Cash and alternative assets are never shocked.
 */
export function isEquityHolding(holding: Holding): boolean {
  if (holding.holdingType !== HoldingType.SECURITY) return false;
  const instrumentType = holding.instrument?.instrumentType;
  if (instrumentType) return instrumentType === "EQUITY";
  return holding.assetKind === AssetKind.INVESTMENT;
}

function holdingLabel(holding: Holding): string {
  return (
    holding.instrument?.symbol ?? holding.instrument?.name ?? holding.localCurrency ?? holding.id
  );
}

export function runEquityShock(holdings: Holding[], shockPercent: number): StressResult {
  const shockFraction = shockPercent / 100;
  const baseCurrency = holdings[0]?.baseCurrency ?? "USD";

  const stressed: StressedHolding[] = holdings.map((holding) => {
    const currentValue = holding.marketValue?.base ?? 0;
    const equity = isEquityHolding(holding);
    const estimatedChange = equity ? -currentValue * shockFraction : 0;
    return {
      id: holding.id,
      label: holdingLabel(holding),
      name: holding.instrument?.symbol ? (holding.instrument.name ?? undefined) : undefined,
      isEquity: equity,
      currentValue,
      estimatedChange,
      projectedValue: currentValue + estimatedChange,
    };
  });

  const totalCurrentValue = stressed.reduce((sum, h) => sum + h.currentValue, 0);
  const equityCurrentValue = stressed
    .filter((h) => h.isEquity)
    .reduce((sum, h) => sum + h.currentValue, 0);
  const estimatedLoss = stressed.reduce((sum, h) => sum - h.estimatedChange, 0);

  return {
    baseCurrency,
    shockPercent,
    totalCurrentValue,
    equityCurrentValue,
    estimatedLoss,
    projectedValue: totalCurrentValue - estimatedLoss,
    holdings: stressed,
  };
}
