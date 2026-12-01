import type { AccountScope, Holding } from "@/lib/types";

import type { ConversationMessage } from "./conversations-client";
import { studioAppDefinitionSchema, type StudioAppDefinition } from "./definition-schema";
import { describeApplied } from "./describe-definition";
import { GenerateError, type GenerateOutcome } from "./generate-client";
import type { SavedTool } from "./tools-client";

/**
 * One chat turn of the creation workspace, without React: ask the model for a
 * definition, check it against Wealthfolio, save it, and only then confirm.
 *
 * - The model's part ends at the definition. Rows, names and values in the
 *   preview come from holdings, which never enter this exchange.
 * - `saved` is the single source for confirmations: a reply reports a change
 *   only after the server stored it, and reports what the server stored.
 * - Nothing is applied when a step fails. The caller keeps showing the last
 *   saved version and offers the returned `retry`.
 */

export interface TurnState {
  /** Definition of the last saved version; null before the first save. */
  definition: StudioAppDefinition | null;
  /** Live slider value. */
  shockPercent: number | null;
  /** Saved tool this conversation owns, once it exists. */
  toolId?: string;
}

export interface TurnContext {
  conversationId: string;
  scope: AccountScope;
  scopeName: string;
  /** Holdings of the selected scope. Used only locally. */
  holdings: Holding[];
}

export interface TurnDeps {
  generate: (prompt: string, current: StudioAppDefinition | null) => Promise<GenerateOutcome>;
  saveTool: (input: {
    id?: string;
    name: string;
    definition: StudioAppDefinition;
    scope?: AccountScope;
    conversationId?: string;
  }) => Promise<SavedTool>;
}

export type TurnRetry =
  | { kind: "generate"; prompt: string }
  | { kind: "save"; definition: StudioAppDefinition; shockPercent: number; note: string };

export interface TurnResult {
  state: TurnState;
  reply: ConversationMessage;
  /** True only when this turn stored a new version of the tool. */
  saved: boolean;
  retry?: TurnRetry;
}

function reply(content: string, tone?: "error"): ConversationMessage {
  return {
    role: "assistant",
    content,
    ...(tone ? { tone } : {}),
    createdAt: new Date().toISOString(),
  };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Whether a name or ticker the analyst typed matches one of these holdings. */
export function isHeld(term: string, holdings: Holding[]): boolean {
  const needle = term.trim().toLowerCase();
  if (needle.length < 2) return false;
  return holdings.some((holding) => {
    const symbol = holding.instrument?.symbol?.toLowerCase();
    const name = holding.instrument?.name?.toLowerCase();
    return symbol === needle || (name?.includes(needle) ?? false);
  });
}

function quoteList(names: string[]): string {
  return names.map((name) => `“${name}”`).join(", ");
}

/** Stores a candidate definition and builds the confirmation from the result. */
async function persist(
  candidate: StudioAppDefinition,
  shockPercent: number,
  note: string,
  state: TurnState,
  context: TurnContext,
  deps: TurnDeps,
): Promise<TurnResult> {
  const lastSaved = state.definition
    ? "The last saved version is unchanged."
    : "Nothing has been saved yet.";

  const toSave = studioAppDefinitionSchema.safeParse({
    ...candidate,
    control: { ...candidate.control, initialPercent: shockPercent },
  });
  if (!toSave.success) {
    return {
      state,
      saved: false,
      reply: reply(`The generated tool did not pass validation. ${lastSaved}`, "error"),
    };
  }

  let saved: SavedTool;
  try {
    saved = await deps.saveTool({
      id: state.toolId,
      name: toSave.data.title,
      definition: toSave.data,
      scope: context.scope,
      conversationId: context.conversationId,
    });
  } catch (error) {
    const reason = error instanceof Error ? error.message : "The request failed.";
    return {
      state,
      saved: false,
      retry: { kind: "save", definition: candidate, shockPercent, note },
      reply: reply(`The change could not be saved: ${reason} ${lastSaved}`, "error"),
    };
  }

  const after = saved.definition.control.initialPercent;
  const confirmation = describeApplied(state.definition, saved.definition, {
    before: state.definition ? state.shockPercent : null,
    after,
  });
  return {
    state: { definition: saved.definition, shockPercent: after, toolId: saved.id },
    saved: true,
    reply: reply(note ? `${confirmation} ${note}` : confirmation),
  };
}

export async function runTurn(
  prompt: string,
  state: TurnState,
  context: TurnContext,
  deps: TurnDeps,
): Promise<TurnResult> {
  // The model sees the tool as the analyst sees it: with the live slider value.
  const current = state.definition && {
    ...state.definition,
    control: {
      ...state.definition.control,
      initialPercent: state.shockPercent ?? state.definition.control.initialPercent,
    },
  };

  let outcome: GenerateOutcome;
  try {
    outcome = await deps.generate(prompt, current);
  } catch (error) {
    const reason =
      error instanceof GenerateError
        ? error.message
        : "Something went wrong while generating. Please retry.";
    const lastSaved = state.definition ? " The last saved version is unchanged." : "";
    return {
      state,
      saved: false,
      retry: { kind: "generate", prompt },
      reply: reply(`${reason}${lastSaved}`, "error"),
    };
  }

  if (outcome.status === "unsupported") {
    return { state, saved: false, reply: reply(outcome.message) };
  }

  // A security the analyst named must exist in the selected portfolio. The
  // check runs here, on Wealthfolio's holdings; the model cannot answer it.
  const missing = outcome.requestedHoldings.filter((name) => !isHeld(name, context.holdings));
  if (missing.length > 0) {
    const available =
      context.holdings.length === 0
        ? `“${context.scopeName}” has no holdings.`
        : `A breakdown by holding lists everything held in “${context.scopeName}”.`;
    return {
      state,
      saved: false,
      reply: reply(
        `${quoteList(missing)} ${missing.length === 1 ? "is" : "are"} not held in “${context.scopeName}”, so nothing was changed. ${available}`,
      ),
    };
  }

  const { control } = outcome.definition;
  // Create: adopt the model's initial shock. Refine: keep the live value unless
  // the model changed it because the analyst asked for a different shock.
  const wanted =
    current && control.initialPercent === current.control.initialPercent
      ? current.control.initialPercent
      : control.initialPercent;
  const shockPercent = clamp(wanted, control.minPercent, control.maxPercent);

  const found = outcome.requestedHoldings;
  const note =
    found.length > 0 && outcome.definition.views.some((view) => view.kind === "holdingsBreakdown")
      ? `${quoteList(found)} ${found.length === 1 ? "is" : "are"} held in “${context.scopeName}”. The table lists every holding there; it cannot be limited to one.`
      : "";

  const result = await persist(outcome.definition, shockPercent, note, state, context, deps);
  // A definition that failed validation can only be fixed by asking again.
  return result.saved || result.retry ? result : { ...result, retry: { kind: "generate", prompt } };
}

/** Retries storing a definition that was generated but not saved. No model call. */
export async function retrySave(
  retry: Extract<TurnRetry, { kind: "save" }>,
  state: TurnState,
  context: TurnContext,
  deps: TurnDeps,
): Promise<TurnResult> {
  return persist(retry.definition, retry.shockPercent, retry.note, state, context, deps);
}
