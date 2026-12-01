import { describe, expect, it, vi } from "vitest";

import type { Holding } from "@/lib/types";

import type { StudioAppDefinition } from "./definition-schema";
import { SUMMARY_ONLY, SYNTHETIC_HOLDINGS, WITH_BREAKDOWN } from "./eval-fixtures";
import { GenerateError, type GenerateOutcome } from "./generate-client";
import { retrySave, runTurn, type TurnContext, type TurnDeps, type TurnState } from "./run-turn";
import type { SavedTool } from "./tools-client";

/**
 * Evals for one chat turn, with a deterministic model stub and a stubbed
 * store. They pin what the analyst is told to what was applied and saved.
 */

const EMPTY: TurnState = { definition: null, shockPercent: null };

function context(holdings: Holding[] = SYNTHETIC_HOLDINGS): TurnContext {
  return {
    conversationId: "conversation-1",
    scope: { type: "account", accountId: "acc-synthetic" },
    scopeName: "Synthetic portfolio",
    holdings,
  };
}

function ok(definition: StudioAppDefinition, requestedHoldings: string[] = []): GenerateOutcome {
  return { status: "ok", definition, requestedHoldings };
}

/** A store that keeps tools like the server does: one per conversation. */
function stubs(model: GenerateOutcome | Error) {
  const stored = new Map<string, SavedTool>();
  let nextId = 1;
  const generate = vi.fn<TurnDeps["generate"]>(async () => {
    if (model instanceof Error) throw model;
    return model;
  });
  const saveTool = vi.fn<TurnDeps["saveTool"]>(async (input) => {
    const existing =
      (input.id && stored.get(input.id)) ||
      [...stored.values()].find((tool) => tool.conversationId === input.conversationId);
    const tool: SavedTool = {
      id: existing?.id ?? `tool-${nextId++}`,
      name: input.name,
      definition: input.definition,
      scope: input.scope,
      conversationId: input.conversationId,
      createdAt: existing?.createdAt ?? "t0",
      updatedAt: "t1",
    };
    stored.set(tool.id, tool);
    return tool;
  });
  return { generate, saveTool, stored };
}

describe("holdings grounding", () => {
  it("does not apply or confirm a breakdown for a security the portfolio does not hold", async () => {
    const deps = stubs(ok(WITH_BREAKDOWN, ["nvidia"]));
    const saved: TurnState = { definition: SUMMARY_ONLY, shockPercent: 10, toolId: "tool-1" };

    const result = await runTurn("add breakdown for nvidia", saved, context(), deps);

    expect(deps.saveTool).not.toHaveBeenCalled();
    expect(result.saved).toBe(false);
    expect(result.state).toBe(saved);
    expect(result.reply.content).toBe(
      "“nvidia” is not held in “Synthetic portfolio”, so nothing was changed. A breakdown by holding lists everything held in “Synthetic portfolio”.",
    );
    expect(result.reply.content).not.toMatch(/Updated|Added/);
  });

  it("recognises a named security by symbol or by name when it is held", async () => {
    for (const term of ["DEMOEQ1", "demo equity two"]) {
      const deps = stubs(ok(WITH_BREAKDOWN, [term]));
      const result = await runTurn(`add breakdown for ${term}`, EMPTY, context(), deps);
      expect(result.saved).toBe(true);
      expect(result.reply.content).toContain(`“${term}” is held in “Synthetic portfolio”.`);
    }
  });

  it("says an empty portfolio has no holdings", async () => {
    const deps = stubs(ok(WITH_BREAKDOWN, ["nvidia"]));
    const result = await runTurn("add breakdown for nvidia", EMPTY, context([]), deps);
    expect(result.saved).toBe(false);
    expect(result.reply.content).toContain("“Synthetic portfolio” has no holdings.");
  });

  it("gives the model the prompt and the definition, never holdings", async () => {
    const deps = stubs(ok(WITH_BREAKDOWN));
    const saved: TurnState = { definition: SUMMARY_ONLY, shockPercent: 20, toolId: "tool-1" };
    await runTurn("Add a breakdown by holding", saved, context(), deps);

    expect(deps.generate).toHaveBeenCalledTimes(1);
    const sent = JSON.stringify(deps.generate.mock.calls[0]);
    for (const marker of ["DEMOEQ1", "Demo Equity", "360", "acc-synthetic", "marketValue"]) {
      expect(sent).not.toContain(marker);
    }
  });
});

describe("refinement", () => {
  it("adds the holdings table, keeps the live slider value and reports only that", async () => {
    const deps = stubs(
      ok({ ...WITH_BREAKDOWN, control: { ...WITH_BREAKDOWN.control, initialPercent: 20 } }),
    );
    // Saved at 10%, then the analyst moved the slider to 20%.
    const saved: TurnState = { definition: SUMMARY_ONLY, shockPercent: 20, toolId: "tool-1" };

    const result = await runTurn("Add a breakdown by holding", saved, context(), deps);

    expect(result.state.shockPercent).toBe(20);
    expect(result.state.definition?.views).toEqual(WITH_BREAKDOWN.views);
    expect(result.reply.content).toBe(
      "Updated “Equity stress test”. Added a breakdown by holding. Your slider position is unchanged.",
    );
  });

  it("reports a slider move instead of claiming it is unchanged", async () => {
    const deps = stubs(
      ok({ ...SUMMARY_ONLY, control: { ...SUMMARY_ONLY.control, initialPercent: 30 } }),
    );
    const saved: TurnState = { definition: SUMMARY_ONLY, shockPercent: 10, toolId: "tool-1" };

    const result = await runTurn("Make it a 30% decline", saved, context(), deps);

    expect(result.state.shockPercent).toBe(30);
    expect(result.reply.content).toBe("Updated “Equity stress test”. The slider is now at 30%.");
    expect(result.reply.content).not.toContain("unchanged");
  });

  it("moves the slider into a narrowed range and says so", async () => {
    const narrowed = {
      ...SUMMARY_ONLY,
      control: { initialPercent: 40, minPercent: 0, maxPercent: 25, stepPercent: 1 },
    };
    const deps = stubs(ok({ ...narrowed, control: { ...narrowed.control, initialPercent: 25 } }));
    const saved: TurnState = { definition: SUMMARY_ONLY, shockPercent: 40, toolId: "tool-1" };

    const result = await runTurn("Limit the slider to 25%", saved, context(), deps);

    expect(result.state.shockPercent).toBe(25);
    expect(result.reply.content).toBe(
      "Updated “Equity stress test”. The slider now runs 0–25% in steps of 1. The slider is now at 25%.",
    );
  });

  it("confirms what the server stored, not what the model returned", async () => {
    const deps = stubs(ok(WITH_BREAKDOWN));
    // The store keeps the summary-only version regardless of the request.
    deps.saveTool.mockImplementationOnce(async (input) => ({
      id: "tool-1",
      name: input.name,
      definition: { ...SUMMARY_ONLY, control: input.definition.control },
      createdAt: "t0",
      updatedAt: "t1",
    }));
    const saved: TurnState = { definition: SUMMARY_ONLY, shockPercent: 10, toolId: "tool-1" };

    const result = await runTurn("Add a breakdown by holding", saved, context(), deps);

    expect(result.reply.content).toBe("No change was needed to “Equity stress test”.");
    expect(result.state.definition?.views).toEqual(SUMMARY_ONLY.views);
  });

  it("keeps the last saved tool and confirms nothing after an invalid model response", async () => {
    const deps = stubs(new GenerateError("The model response did not match the supported schema."));
    const saved: TurnState = { definition: SUMMARY_ONLY, shockPercent: 20, toolId: "tool-1" };

    const result = await runTurn("Add a breakdown by holding", saved, context(), deps);

    expect(deps.saveTool).not.toHaveBeenCalled();
    expect(result.saved).toBe(false);
    expect(result.state).toBe(saved);
    expect(result.reply.tone).toBe("error");
    expect(result.reply.content).not.toMatch(/Updated|Built|Added/);
    expect(result.retry).toEqual({ kind: "generate", prompt: "Add a breakdown by holding" });
  });

  it("keeps the last saved tool and confirms nothing after a failed save, then retries without the model", async () => {
    const deps = stubs(ok(WITH_BREAKDOWN));
    deps.saveTool.mockRejectedValueOnce(new Error("Request failed (500)"));
    const saved: TurnState = { definition: SUMMARY_ONLY, shockPercent: 10, toolId: "tool-1" };

    const failed = await runTurn("Add a breakdown by holding", saved, context(), deps);

    expect(failed.saved).toBe(false);
    expect(failed.state).toBe(saved);
    expect(failed.reply.tone).toBe("error");
    expect(failed.reply.content).toBe(
      "The change could not be saved: Request failed (500) The last saved version is unchanged.",
    );
    expect(failed.retry?.kind).toBe("save");

    if (failed.retry?.kind !== "save") throw new Error("expected a save retry");
    const retried = await retrySave(failed.retry, failed.state, context(), deps);

    expect(deps.generate).toHaveBeenCalledTimes(1);
    expect(retried.saved).toBe(true);
    expect(retried.state.toolId).toBe("tool-1");
    expect(retried.reply.content).toBe(
      "Updated “Equity stress test”. Added a breakdown by holding. Your slider position is unchanged.",
    );
  });

  it("refuses a definition that fails validation before it reaches the store", async () => {
    const invalid = { ...SUMMARY_ONLY, title: "<img src=x onerror=alert(1)>" };
    const deps = stubs(ok(invalid));

    const result = await runTurn("Rename it", EMPTY, context(), deps);

    expect(deps.saveTool).not.toHaveBeenCalled();
    expect(result.saved).toBe(false);
    expect(result.reply.tone).toBe("error");
    expect(result.retry?.kind).toBe("generate");
  });
});

describe("persistence", () => {
  it("saves once on generation and updates the same tool on refinement", async () => {
    const deps = stubs(ok(SUMMARY_ONLY));

    const created = await runTurn("Build a 10% stress test", EMPTY, context(), deps);
    expect(deps.saveTool).toHaveBeenCalledTimes(1);
    expect(deps.saveTool.mock.calls[0][0]).toMatchObject({
      id: undefined,
      conversationId: "conversation-1",
    });
    expect(created.state.toolId).toBe("tool-1");
    expect(created.reply.content).toBe(
      "Built “Equity stress test”. It starts at a 10% equity decline (slider 0–50%) and shows the loss summary.",
    );

    deps.generate.mockResolvedValueOnce(ok(WITH_BREAKDOWN));
    const refined = await runTurn("Add a breakdown by holding", created.state, context(), deps);

    expect(deps.saveTool).toHaveBeenCalledTimes(2);
    expect(deps.saveTool.mock.calls[1][0]).toMatchObject({ id: "tool-1" });
    expect(refined.state.toolId).toBe("tool-1");
    expect(deps.stored.size).toBe(1);
  });

  it("does not create a second tool when the first create is repeated", async () => {
    const deps = stubs(ok(SUMMARY_ONLY));
    // Two submissions from the same conversation, neither knowing a tool id yet.
    const [first, second] = await Promise.all([
      runTurn("Build a 10% stress test", EMPTY, context(), deps),
      runTurn("Build a 10% stress test", EMPTY, context(), deps),
    ]);
    expect(first.state.toolId).toBe(second.state.toolId);
    expect(deps.stored.size).toBe(1);
  });

  it("gives a new conversation its own tool", async () => {
    const deps = stubs(ok(SUMMARY_ONLY));
    const first = await runTurn("Build a 10% stress test", EMPTY, context(), deps);
    const second = await runTurn(
      "Build a 10% stress test",
      EMPTY,
      { ...context(), conversationId: "conversation-2" },
      deps,
    );
    expect(second.state.toolId).not.toBe(first.state.toolId);
    expect(deps.stored.size).toBe(2);
  });

  it("saves nothing for an unsupported request", async () => {
    const deps = stubs({ status: "unsupported", message: "Only stress tests are supported." });
    const result = await runTurn("Add a Monte Carlo simulation", EMPTY, context(), deps);
    expect(deps.saveTool).not.toHaveBeenCalled();
    expect(result.reply.content).toBe("Only stress tests are supported.");
  });
});
