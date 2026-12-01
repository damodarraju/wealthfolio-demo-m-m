// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@/test/render";
import type { Holding } from "@/lib/types";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import AppStudioPage from "./app-studio-page";
import AppStudioToolPage from "./app-studio-tool-page";
import AppStudioWorkspacePage from "./app-studio-workspace-page";
import { holding, SUMMARY_ONLY, SYNTHETIC_HOLDINGS, WITH_BREAKDOWN } from "./lib/eval-fixtures";
import type { GenerateOutcome } from "./lib/generate-client";
import type { SavedTool } from "./lib/tools-client";

/**
 * Page-level evals. The model, the tool store and holdings are all stubbed:
 * nothing here spends API credits or needs a server.
 */

const stubs = vi.hoisted(() => ({
  holdings: [] as unknown[],
  generateDefinition: vi.fn(),
  saveTool: vi.fn(),
  setToolArchived: vi.fn(),
  listTools: vi.fn(),
  listConversations: vi.fn(),
  saveConversation: vi.fn(),
}));

vi.mock("@/hooks/use-holdings", () => ({
  useHoldings: () => ({ holdings: stubs.holdings, isLoading: false }),
}));
vi.mock("@/hooks/use-accounts", () => ({ useAccounts: () => ({ accounts: [] }) }));
vi.mock("@/hooks/use-portfolios", () => ({ usePortfolios: () => ({ data: [] }) }));
vi.mock("@/components/account-filter-selector", () => ({ AccountScopeSelector: () => null }));
vi.mock("./lib/generate-client", async (original) => ({
  ...(await original<typeof import("./lib/generate-client")>()),
  generateDefinition: stubs.generateDefinition,
}));
vi.mock("./lib/tools-client", async (original) => ({
  ...(await original<typeof import("./lib/tools-client")>()),
  listTools: stubs.listTools,
  saveTool: stubs.saveTool,
  setToolArchived: stubs.setToolArchived,
}));
vi.mock("./lib/conversations-client", async (original) => ({
  ...(await original<typeof import("./lib/conversations-client")>()),
  listConversations: stubs.listConversations,
  saveConversation: stubs.saveConversation,
}));

const SAVED_TOOL: SavedTool = {
  id: "tool-1",
  name: "Equity stress test",
  definition: WITH_BREAKDOWN,
  createdAt: "t0",
  updatedAt: "t0",
};

function renderAt(path: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="app-studio" element={<AppStudioPage />} />
          <Route path="app-studio/new" element={<AppStudioWorkspacePage />} />
          <Route path="app-studio/:toolId" element={<AppStudioToolPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

async function send(prompt: string) {
  const input = await screen.findByTestId("studio-prompt");
  fireEvent.change(input, { target: { value: prompt } });
  fireEvent.click(screen.getByTestId("send-message"));
}

function modelReplies(outcome: GenerateOutcome) {
  stubs.generateDefinition.mockResolvedValueOnce(outcome);
}

beforeEach(() => {
  stubs.holdings = SYNTHETIC_HOLDINGS;
  for (const stub of [
    stubs.generateDefinition,
    stubs.saveTool,
    stubs.setToolArchived,
    stubs.listTools,
    stubs.listConversations,
    stubs.saveConversation,
  ]) {
    stub.mockReset();
  }
  stubs.listTools.mockResolvedValue([]);
  stubs.listConversations.mockResolvedValue([]);
  stubs.saveConversation.mockImplementation(async (conversation: unknown) => conversation);
  stubs.saveTool.mockImplementation(async (input: Partial<SavedTool>) => ({
    ...SAVED_TOOL,
    ...input,
    id: input.id ?? "tool-1",
  }));
});

describe("saved tool page", () => {
  it("renders from current holdings without calling the model", async () => {
    stubs.listTools.mockResolvedValue([SAVED_TOOL]);
    const view = renderAt("/app-studio/tool-1");

    expect(await screen.findByRole("heading", { name: "Equity stress test" })).toBeInTheDocument();
    expect(screen.getByTestId("estimated-loss").textContent).toContain("60.00");
    expect(screen.getByTestId("holdings-breakdown").textContent).not.toMatch(/NVDA|NVIDIA/i);

    // Holdings change in Wealthfolio; the reopened tool follows them.
    stubs.holdings = [
      ...SYNTHETIC_HOLDINGS,
      holding({
        id: "eq-3",
        marketValue: { local: 400, base: 400 },
        instrument: { id: "a3", symbol: "DEMOEQ3", instrumentType: "EQUITY" } as never,
      }),
    ] satisfies Holding[];
    view.unmount();
    renderAt("/app-studio/tool-1");

    expect(await screen.findByTestId("estimated-loss")).toHaveTextContent("100.00");
    expect(stubs.generateDefinition).not.toHaveBeenCalled();
    expect(stubs.saveTool).not.toHaveBeenCalled();
  });

  it("shows “Tool not found” for a deleted tool", async () => {
    renderAt("/app-studio/gone");
    expect(await screen.findByRole("heading", { name: "Tool not found" })).toBeInTheDocument();
    expect(screen.getByTestId("back-to-custom-tools")).toBeInTheDocument();
  });
});

describe("archive and restore", () => {
  const ARCHIVED_TOOL: SavedTool = {
    ...SAVED_TOOL,
    id: "tool-2",
    name: "Archived stress test",
    archivedAt: "2026-12-01T12:00:00Z",
  };

  /** The stubbed store restores the tool, so later list reads show it active. */
  function restoreSucceeds(others: SavedTool[]) {
    const restored = { ...ARCHIVED_TOOL, archivedAt: undefined };
    stubs.setToolArchived.mockImplementation(async () => {
      stubs.listTools.mockResolvedValue([...others, restored]);
      return restored;
    });
  }

  it("hides archived tools from the active list and restores them from the Archived view", async () => {
    stubs.listTools.mockResolvedValue([SAVED_TOOL, ARCHIVED_TOOL]);
    restoreSucceeds([SAVED_TOOL]);
    renderAt("/app-studio");

    expect(await screen.findByTestId("tool-row-tool-1")).toBeInTheDocument();
    expect(screen.queryByTestId("tool-row-tool-2")).toBeNull();
    expect(screen.getByTestId("view-archived")).toHaveTextContent("Archived (1)");

    fireEvent.click(screen.getByTestId("view-archived"));
    expect(await screen.findByTestId("tool-row-tool-2")).toHaveTextContent("Archived stress test");
    expect(screen.queryByTestId("tool-row-tool-1")).toBeNull();

    fireEvent.click(screen.getByTestId("restore-tool-tool-2"));

    await waitFor(() =>
      expect(screen.getByTestId("view-archived")).toHaveTextContent("Archived (0)"),
    );
    expect(stubs.setToolArchived.mock.calls[0][0]).toEqual({ id: "tool-2", archived: false });
    expect(screen.getByTestId("view-active")).toHaveTextContent("Active (2)");
  });

  it("keeps the tool in place and shows an error when archiving fails", async () => {
    stubs.listTools.mockResolvedValue([SAVED_TOOL]);
    stubs.setToolArchived.mockRejectedValue(new Error("Request failed (500)"));
    renderAt("/app-studio/tool-1");

    await screen.findByRole("heading", { name: "Equity stress test" });
    fireEvent.click(screen.getByTestId("tool-page-actions"));
    fireEvent.click(await screen.findByTestId("archive-or-restore"));

    expect(await screen.findByTestId("archive-error")).toHaveTextContent("Request failed (500)");
    expect(screen.queryByTestId("archived-banner")).toBeNull();
    expect(screen.getByTestId("estimated-loss")).toBeInTheDocument();
  });

  it("shows the archived status on the tool's URL and restores it there", async () => {
    stubs.listTools.mockResolvedValue([ARCHIVED_TOOL]);
    restoreSucceeds([]);
    renderAt("/app-studio/tool-2");

    expect(await screen.findByTestId("archived-banner")).toHaveTextContent("This tool is archived");
    expect(screen.queryByTestId("refine-tool")).toBeNull();
    // Still the tool, calculated from current holdings.
    expect(screen.getByTestId("estimated-loss")).toHaveTextContent("60.00");

    fireEvent.click(screen.getByTestId("restore-tool"));

    await waitFor(() => expect(screen.queryByTestId("archived-banner")).toBeNull());
    expect(stubs.setToolArchived.mock.calls[0][0]).toEqual({ id: "tool-2", archived: false });
    expect(screen.getByTestId("refine-tool")).toBeInTheDocument();
    expect(stubs.generateDefinition).not.toHaveBeenCalled();
  });
});

describe("creation workspace", () => {
  it("saves the first valid generation and only then shows the saved status", async () => {
    modelReplies({ status: "ok", definition: SUMMARY_ONLY, requestedHoldings: [] });
    renderAt("/app-studio/new?conversation=c1");

    await screen.findByTestId("studio-prompt");
    expect(screen.queryByTestId("saved-status")).toBeNull();
    expect(screen.queryByTestId("save-tool")).toBeNull();

    await send("Build a 10% stress test");

    expect(await screen.findByTestId("saved-status")).toHaveTextContent("Saved to Custom Tools");
    expect(screen.getByTestId("open-saved-tool")).toHaveTextContent("Open tool");
    expect(stubs.saveTool).toHaveBeenCalledTimes(1);
    expect(stubs.saveTool.mock.calls[0][0]).toMatchObject({ conversationId: "c1" });
    expect(
      screen.getByText(
        "Built “Equity stress test”. It starts at a 10% equity decline (slider 0–50%) and shows the loss summary.",
      ),
    ).toBeInTheDocument();
  });

  it("adds a table from actual holdings and keeps the live slider value", async () => {
    stubs.listTools.mockResolvedValue([{ ...SAVED_TOOL, definition: SUMMARY_ONLY }]);
    stubs.listConversations.mockResolvedValue([
      {
        id: "c1",
        toolId: "tool-1",
        messages: [],
        definition: SUMMARY_ONLY,
        shockPercent: 10,
        updatedAt: "t0",
      },
    ]);
    renderAt("/app-studio/new?conversation=c1");

    fireEvent.change(await screen.findByTestId("shock-slider"), { target: { value: "20" } });
    modelReplies({
      status: "ok",
      definition: { ...WITH_BREAKDOWN, control: { ...WITH_BREAKDOWN.control, initialPercent: 20 } },
      requestedHoldings: [],
    });
    await send("Add a breakdown by holding");

    const table = await screen.findByTestId("holdings-breakdown");
    expect(table.textContent).toContain("DEMOEQ1");
    expect(table.textContent).not.toMatch(/NVDA|NVIDIA/i);
    expect(screen.getByTestId("shock-value")).toHaveTextContent("20%");
    expect(stubs.saveTool.mock.calls[0][0]).toMatchObject({ id: "tool-1" });
    expect(
      screen.getByText(
        "Updated “Equity stress test”. Added a breakdown by holding. Your slider position is unchanged.",
      ),
    ).toBeInTheDocument();
  });

  it("does not add or confirm anything for a holding the portfolio lacks", async () => {
    modelReplies({ status: "ok", definition: WITH_BREAKDOWN, requestedHoldings: ["nvidia"] });
    renderAt("/app-studio/new?conversation=c1");

    await send("add breakdown for nvidia");

    expect(
      await screen.findByText(/“nvidia” is not held in “All accounts”, so nothing was changed\./),
    ).toBeInTheDocument();
    expect(stubs.saveTool).not.toHaveBeenCalled();
    expect(screen.queryByTestId("holdings-breakdown")).toBeNull();
    expect(screen.queryByTestId("saved-status")).toBeNull();
  });

  it("shows no success and offers a retry when saving fails, then saves once on retry", async () => {
    modelReplies({ status: "ok", definition: SUMMARY_ONLY, requestedHoldings: [] });
    stubs.saveTool.mockRejectedValueOnce(new Error("Request failed (500)"));
    renderAt("/app-studio/new?conversation=c1");

    await send("Build a 10% stress test");

    expect(await screen.findByTestId("turn-retry")).toHaveTextContent("The change was not saved");
    expect(screen.queryByTestId("saved-status")).toBeNull();
    expect(screen.queryByText(/^Built /)).toBeNull();

    fireEvent.click(screen.getByTestId("retry-turn"));

    expect(await screen.findByTestId("saved-status")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByTestId("turn-retry")).toBeNull());
    expect(stubs.generateDefinition).toHaveBeenCalledTimes(1);
    expect(stubs.saveTool).toHaveBeenCalledTimes(2);
  });

  it("keeps the last saved version when the model response is invalid", async () => {
    stubs.listTools.mockResolvedValue([{ ...SAVED_TOOL, definition: SUMMARY_ONLY }]);
    stubs.listConversations.mockResolvedValue([
      { id: "c1", toolId: "tool-1", messages: [], definition: SUMMARY_ONLY, updatedAt: "t0" },
    ]);
    stubs.generateDefinition.mockRejectedValueOnce(new Error("boom"));
    renderAt("/app-studio/new?conversation=c1");

    await send("Add a breakdown by holding");

    expect(await screen.findByTestId("turn-retry")).toHaveTextContent(
      "The preview below still shows the last saved version.",
    );
    expect(stubs.saveTool).not.toHaveBeenCalled();
    expect(screen.queryByTestId("holdings-breakdown")).toBeNull();
    expect(screen.getByTestId("estimated-loss")).toHaveTextContent("60.00");
  });

  it("ignores a second submission while one is running", async () => {
    let release: (outcome: GenerateOutcome) => void = () => undefined;
    stubs.generateDefinition.mockImplementationOnce(
      () => new Promise<GenerateOutcome>((resolve) => (release = resolve)),
    );
    renderAt("/app-studio/new?conversation=c1");

    await send("Build a 10% stress test");
    const input = screen.getByTestId("studio-prompt");
    fireEvent.change(input, { target: { value: "Build a 10% stress test" } });
    fireEvent.keyDown(input, { key: "Enter" });
    release({ status: "ok", definition: SUMMARY_ONLY, requestedHoldings: [] });

    expect(await screen.findByTestId("saved-status")).toBeInTheDocument();
    expect(stubs.generateDefinition).toHaveBeenCalledTimes(1);
    expect(stubs.saveTool).toHaveBeenCalledTimes(1);
  });
});
