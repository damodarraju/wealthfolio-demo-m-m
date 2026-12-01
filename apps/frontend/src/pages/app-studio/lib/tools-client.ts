import { profileFetch } from "@/features/profiles/session";
import type { AccountScope } from "@/lib/types";
import { z } from "zod";

import { studioAppDefinitionSchema, type StudioAppDefinition } from "./definition-schema";

/**
 * Saved-tools API (`/api/v1/app-studio/tools`). Definitions are persisted in
 * the profile database on the server and re-validated with zod on read, so a
 * reopened tool renders only supported components. No OpenAI involvement:
 * reopening a tool is a plain read + the local deterministic calculation.
 */

export const TOOLS_QUERY_KEY = ["app-studio", "tools"];

export interface SavedTool {
  id: string;
  name: string;
  definition: StudioAppDefinition;
  /** Account scope the tool was saved with; restored when the tool is opened. */
  scope?: AccountScope;
  /** Conversation that created the tool. */
  conversationId?: string;
  /** Set while the tool is archived: hidden from the active list, kept in full. */
  archivedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export const accountScopeSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("all") }),
  z.object({ type: z.literal("account"), accountId: z.string() }),
  z.object({ type: z.literal("portfolio"), portfolioId: z.string() }),
  z.object({ type: z.literal("accounts"), accountIds: z.array(z.string()) }),
]);

async function parseError(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as { message?: string };
    if (body.message) return body.message;
  } catch {
    // fall through
  }
  return `Request failed (${response.status})`;
}

export async function listTools(): Promise<SavedTool[]> {
  const response = await profileFetch("/api/v1/app-studio/tools");
  if (!response.ok) throw new Error(await parseError(response));
  const body = (await response.json()) as SavedTool[];
  // Skip tools whose definitions this build cannot render instead of failing
  // the whole list. An unreadable scope falls back to the current selection.
  return body
    .filter((tool) => studioAppDefinitionSchema.safeParse(tool.definition).success)
    .map((tool) => ({ ...tool, scope: accountScopeSchema.safeParse(tool.scope).data }));
}

export async function saveTool(input: {
  id?: string;
  name: string;
  definition: StudioAppDefinition;
  scope?: AccountScope;
  /**
   * Workspace conversation the save comes from. The server keeps one tool per
   * conversation, so a retried create never adds a duplicate.
   */
  conversationId?: string;
}): Promise<SavedTool> {
  const response = await profileFetch("/api/v1/app-studio/tools", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  if (!response.ok) throw new Error(await parseError(response));
  const saved = (await response.json()) as SavedTool;
  // What was stored is what gets reported and rendered, so it is checked too.
  const definition = studioAppDefinitionSchema.safeParse(saved.definition);
  if (!definition.success || typeof saved.id !== "string") {
    throw new Error("The server returned a tool this build cannot read.");
  }
  return { ...saved, definition: definition.data };
}

/** Archives or restores a tool. The record, its definition and its chat stay. */
export async function setToolArchived(input: {
  id: string;
  archived: boolean;
}): Promise<SavedTool> {
  const response = await profileFetch(
    `/api/v1/app-studio/tools/${encodeURIComponent(input.id)}/archive`,
    {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ archived: input.archived }),
    },
  );
  if (!response.ok) throw new Error(await parseError(response));
  return (await response.json()) as SavedTool;
}
