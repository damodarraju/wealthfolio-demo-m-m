#!/usr/bin/env node
// Seeds the reproducible App Studio demo portfolio through Wealthfolio's real
// data path (accounts -> activities -> manual quotes -> portfolio update):
//   Stress Demo (EUR): €400 cash + €600 equities (DEMOEQ1 €360, DEMOEQ2 €240)
// Expected stress results: 10% shock -> €60 loss / €940; 20% -> €120 / €880.
//
// Usage: node scripts/seed-stress-demo.mjs   (dev server must be running)

const BASE = process.env.WF_API_BASE ?? "http://127.0.0.1:8088/api/v1";

async function api(method, path, body) {
  const response = await fetch(`${BASE}${path}`, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  if (!response.ok) {
    throw new Error(`${method} ${path} -> ${response.status}: ${text}`);
  }
  return text ? JSON.parse(text) : undefined;
}

const ACCOUNT_NAME = "Stress Demo (EUR)";

async function main() {
  // The acceptance criteria are stated in EUR; make EUR the display currency.
  const settings = await api("GET", "/settings");
  if (settings.baseCurrency !== "EUR") {
    await api("PUT", "/settings", { baseCurrency: "EUR" });
    console.log(`Base currency ${settings.baseCurrency || "(unset)"} -> EUR`);
    if (settings.baseCurrency === "USD") {
      // Keep any pre-existing USD holdings convertible.
      await api("POST", "/exchange-rates", {
        fromCurrency: "USD",
        toCurrency: "EUR",
        rate: 0.9,
        source: "MANUAL",
      }).catch(() =>
        console.log("Note: could not add USD->EUR rate; non-EUR accounts may show gaps."),
      );
    }
  }

  const accounts = await api("GET", "/accounts");
  if (accounts.some((a) => a.name === ACCOUNT_NAME)) {
    console.log(`Account "${ACCOUNT_NAME}" already exists - nothing to do.`);
    console.log("Delete it in Settings > Accounts to reseed.");
    return;
  }

  const account = await api("POST", "/accounts", {
    name: ACCOUNT_NAME,
    accountType: "SECURITIES",
    currency: "EUR",
    group: "Demo",
    isDefault: false,
    isActive: true,
    isArchived: false,
    trackingMode: "TRANSACTIONS",
  });
  console.log(`Created account ${account.id}`);

  const activity = (body) => api("POST", "/activities", { fee: 0, needsReview: false, ...body });

  // €1000 in, then €600 into two equities -> €400 cash remains.
  await activity({
    accountId: account.id,
    activityType: "DEPOSIT",
    activityDate: "2025-01-02T10:00:00Z",
    amount: 1000,
    currency: "EUR",
  });

  const equity = (symbol, name) => ({
    symbol,
    name,
    kind: "INVESTMENT",
    quoteCcy: "EUR",
    quoteMode: "MANUAL",
  });

  await activity({
    accountId: account.id,
    activityType: "BUY",
    activityDate: "2025-01-10T10:00:00Z",
    quantity: 6,
    unitPrice: 60,
    currency: "EUR",
    asset: equity("DEMOEQ1", "Demo Equity One"),
  });
  await activity({
    accountId: account.id,
    activityType: "BUY",
    activityDate: "2025-01-10T10:00:00Z",
    quantity: 4,
    unitPrice: 60,
    currency: "EUR",
    asset: equity("DEMOEQ2", "Demo Equity Two"),
  });
  console.log("Created deposit and two equity buys");

  // Manual quotes pin current values: DEMOEQ1 6 x 60 = 360, DEMOEQ2 4 x 60 = 240.
  const assets = await api("GET", "/assets");
  const bySymbol = new Map(assets.map((a) => [a.displayCode ?? a.name, a.id]).filter(([k]) => k));
  const quoteDate = "2026-11-28T21:00:00Z";
  for (const [symbol, price] of [
    ["DEMOEQ1", 60],
    ["DEMOEQ2", 60],
  ]) {
    const assetId = bySymbol.get(symbol) ?? assets.find((a) => a.name?.includes(symbol))?.id;
    if (!assetId) throw new Error(`Asset ${symbol} not found after seeding`);
    await api("PUT", `/market-data/quotes/${assetId}`, {
      id: `${assetId}-demo`,
      assetId,
      timestamp: quoteDate,
      open: String(price),
      high: String(price),
      low: String(price),
      close: String(price),
      adjclose: String(price),
      volume: "0",
      currency: "EUR",
      dataSource: "MANUAL",
      createdAt: quoteDate,
      notes: null,
    });
  }
  console.log("Set manual quotes");

  await api("POST", "/portfolio/update", {});
  console.log("Triggered portfolio update.");
  console.log(`Done. Select "${ACCOUNT_NAME}" in App Studio: €600 equities + €400 cash = €1000.`);
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
