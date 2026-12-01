// @vitest-environment jsdom
import { render, screen, within } from "@/test/render";
import { describe, expect, it } from "vitest";

import type { StudioAppDefinition } from "../lib/definition-schema";
import { holding, SYNTHETIC_HOLDINGS, WITH_BREAKDOWN } from "../lib/eval-fixtures";
import { StressPreview } from "./stress-preview";

function renderPreview(definition: StudioAppDefinition, holdings = SYNTHETIC_HOLDINGS) {
  return render(
    <StressPreview
      definition={definition}
      holdings={holdings}
      scopeName="Synthetic portfolio"
      shockPercent={10}
      onShockChange={() => undefined}
    />,
  );
}

function rowLabels(): string[] {
  const table = screen.getByTestId("holdings-breakdown");
  return within(table)
    .getAllByRole("row")
    .slice(1)
    .map((row) => within(row).getAllByRole("cell")[0].textContent ?? "");
}

describe("StressPreview", () => {
  it("fills the breakdown only from the portfolio's holdings", () => {
    renderPreview(WITH_BREAKDOWN);

    expect(rowLabels()).toEqual([
      "DEMOEQ1Demo Equity One",
      "DEMOEQ2Demo Equity Two",
      "EURnot shocked",
    ]);
    expect(screen.getByTestId("stress-preview").textContent).not.toMatch(/NVDA|NVIDIA/i);
  });

  it("ignores rows a definition tries to carry", () => {
    // A payload like this is rejected before it gets here; even if it were
    // not, the renderer has nothing that reads rows from a definition.
    const tampered = {
      ...WITH_BREAKDOWN,
      rows: [{ symbol: "NVDA", name: "NVIDIA Corporation", value: 5000 }],
      views: [
        { kind: "summary" },
        { kind: "holdingsBreakdown", rows: [{ symbol: "NVDA", name: "NVIDIA Corporation" }] },
      ],
    } as unknown as StudioAppDefinition;

    renderPreview(tampered);

    expect(rowLabels()).toHaveLength(SYNTHETIC_HOLDINGS.length);
    expect(screen.getByTestId("stress-preview").textContent).not.toMatch(/NVDA|NVIDIA/i);
  });

  it("follows the holdings it is given", () => {
    const { rerender } = renderPreview(WITH_BREAKDOWN);
    expect(screen.getByTestId("estimated-loss").textContent).toContain("60.00");

    const grown = [
      ...SYNTHETIC_HOLDINGS,
      holding({
        id: "eq-3",
        marketValue: { local: 400, base: 400 },
        instrument: {
          id: "asset-eq-3",
          symbol: "DEMOEQ3",
          name: "Demo Equity Three",
          instrumentType: "EQUITY",
        } as never,
      }),
    ];
    rerender(
      <StressPreview
        definition={WITH_BREAKDOWN}
        holdings={grown}
        scopeName="Synthetic portfolio"
        shockPercent={10}
        onShockChange={() => undefined}
      />,
    );

    expect(screen.getByTestId("estimated-loss").textContent).toContain("100.00");
    expect(rowLabels()).toContain("DEMOEQ3Demo Equity Three");
  });

  it("renders a model-provided title as plain text", () => {
    const hostile = { ...WITH_BREAKDOWN, title: "<img src=x onerror=alert(1)> Stress test" };
    const { container } = renderPreview(hostile);

    expect(screen.getByText("<img src=x onerror=alert(1)> Stress test")).toBeInTheDocument();
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("script")).toBeNull();
  });

  it("shows an empty state for a portfolio without holdings", () => {
    renderPreview(WITH_BREAKDOWN, []);

    expect(screen.getByText(/No holdings found for “Synthetic portfolio”/)).toBeInTheDocument();
    expect(screen.queryByTestId("holdings-breakdown")).toBeNull();
    expect(screen.queryByTestId("estimated-loss")).toBeNull();
  });
});
