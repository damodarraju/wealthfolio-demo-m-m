import { profileFetch } from "@/features/profiles/session";
import type { AccountScope } from "@/lib/types";
import { z } from "zod";

import { studioAppDefinitionSchema, type StudioAppDefinition } from "./definition-schema";
import { accountScopeSchema, type SavedTool } from "./tools-client";

/**
 * Workspace conversations (`/api/v1/app-studio/conversations`): the prompts
 * and responses of one draft, plus the draft itself so the preview returns
 * with the history. Stored in the profile database next to the saved tools.
 * Saved tools never read this: a tool page works without any conversation.
 */

export const CONVERSATIONS_QUERY_KEY = ["app-studio", "conversations"];

export interface ConversationMessage {
  role: "user" | "assistant";
  content: string;
  tone?: "error";
  createdAt: string;
}

export interface Conversation {
  id: string;
  /** Saved tool this conversation created or refines, once there is one. */
  toolId?: string;
  messages: ConversationMessage[];
  definition?: StudioAppDefinition;
  shockPercent?: number;
  scope?: AccountScope;
  updatedAt: string;
}

const conversationSchema = z.object({
  id: z.string(),
  toolId: z.string().optional(),
  messages: z.array(
    z.object({
      role: z.enum(["user", "assistant"]),
      content: z.string(),
      tone: z.literal("error").optional(),
      createdAt: z.string(),
    }),
  ),
  // A draft this build cannot render is dropped; the history stays readable.
  definition: studioAppDefinitionSchema.optional().catch(undefined),
  shockPercent: z.number().optional(),
  scope: accountScopeSchema.optional().catch(undefined),
  updatedAt: z.string(),
});

async function parseError(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as { message?: string };
    if (body.message) return body.message;
  } catch {
    // fall through
  }
  return `Request failed (${response.status})`;
}

export async function listConversations(): Promise<Conversation[]> {
  const response = await profileFetch("/api/v1/app-studio/conversations");
  if (!response.ok) throw new Error(await parseError(response));
  const body = (await response.json()) as unknown[];
  return body.flatMap((item) => {
    const parsed = conversationSchema.safeParse(item);
    return parsed.success ? [parsed.data] : [];
  });
}

export async function saveConversation(conversation: Conversation): Promise<Conversation> {
  const { id, ...body } = conversation;
  const response = await profileFetch(
    `/api/v1/app-studio/conversations/${encodeURIComponent(id)}`,
    {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    },
  );
  if (!response.ok) throw new Error(await parseError(response));
  return conversationSchema.parse(await response.json());
}

export function newConversationPath(): string {
  return `/app-studio/new?conversation=${crypto.randomUUID()}`;
}

/**
 * Where "Refine" leads for a saved tool: its latest conversation when one
 * exists, otherwise a new conversation seeded from the tool.
 */
export function refinePath(tool: SavedTool, conversations: Conversation[]): string {
  const existing = conversations.filter((conversation) => conversation.toolId === tool.id).at(-1);
  return existing
    ? `/app-studio/new?conversation=${existing.id}`
    : `${newConversationPath()}&tool=${tool.id}`;
}
