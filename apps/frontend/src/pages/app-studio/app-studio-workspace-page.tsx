import {
  Alert,
  AlertDescription,
  AlertTitle,
  Button,
  Icons,
  Page,
  PageContent,
  PageHeader,
  Spinner,
} from "@wealthfolio/ui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Navigate, useNavigate, useSearchParams } from "react-router-dom";

import { AccountScopeSelector } from "@/components/account-filter-selector";
import { useHoldings } from "@/hooks/use-holdings";
import { useAccountScopeStore } from "@/lib/account-scope-store";

import { BackToCustomTools, useScopeName } from "./app-studio-tool-page";
import { ChatComposer } from "./components/chat-composer";
import { ChatHistory } from "./components/chat-history";
import { StressPreview } from "./components/stress-preview";
import {
  CONVERSATIONS_QUERY_KEY,
  listConversations,
  newConversationPath,
  saveConversation,
  type Conversation,
  type ConversationMessage,
} from "./lib/conversations-client";
import { generateDefinition } from "./lib/generate-client";
import {
  retrySave,
  runTurn,
  type TurnContext,
  type TurnDeps,
  type TurnResult,
  type TurnRetry,
  type TurnState,
} from "./lib/run-turn";
import { listTools, saveTool, TOOLS_QUERY_KEY, type SavedTool } from "./lib/tools-client";

interface WorkspaceProps {
  initial: Conversation;
  tools: SavedTool[];
}

const TURN_DEPS: TurnDeps = { generate: generateDefinition, saveTool };

/**
 * One conversation: its history, the tool it saved, and the live preview.
 * Mounted with `key={conversation id}`, so separate drafts never share state.
 * Every valid generation is saved automatically; the preview always shows the
 * last saved version.
 */
function Workspace({ initial, tools }: WorkspaceProps) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const scope = useAccountScopeStore((state) => state.scope);
  const setScope = useAccountScopeStore((state) => state.setScope);
  const { holdings, isLoading: isHoldingsLoading } = useHoldings(scope);
  const scopeName = useScopeName(scope);

  const [prompt, setPrompt] = useState("");
  const [messages, setMessages] = useState<ConversationMessage[]>(initial.messages);
  // Live slider value sits beside the saved definition: a refinement that only
  // changes views must not reset the analyst's shock.
  const [turn, setTurn] = useState<TurnState>(() => ({
    definition: initial.definition ?? null,
    shockPercent: initial.shockPercent ?? null,
    // A tool deleted since the conversation was stored is no longer "saved".
    toolId: tools.some((tool) => tool.id === initial.toolId) ? initial.toolId : undefined,
  }));
  const [retry, setRetry] = useState<TurnRetry | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  // State updates land a render later; the ref stops a second submit at once.
  const busyRef = useRef(false);

  // Return to the scope the draft was last worked on with (session-only store).
  // Once per conversation: a later refetch must not undo the analyst's selection.
  const scopeRestoredRef = useRef(false);
  useEffect(() => {
    if (scopeRestoredRef.current) return;
    scopeRestoredRef.current = true;
    if (initial.scope) setScope(initial.scope);
  }, [initial.scope, setScope]);

  const { definition, toolId } = turn;
  // An archived tool is read-only until restored from its own page.
  const isArchived = tools.some((tool) => tool.id === toolId && tool.archivedAt);
  const currentShock = turn.shockPercent ?? definition?.control.initialPercent ?? 0;

  /** Stores the conversation; the cache is updated first so a return is instant. */
  const storeConversation = (nextMessages: ConversationMessage[], next: TurnState) => {
    const conversation: Conversation = {
      id: initial.id,
      toolId: next.toolId,
      messages: nextMessages,
      definition: next.definition ?? undefined,
      shockPercent: next.shockPercent ?? undefined,
      scope,
      updatedAt: new Date().toISOString(),
    };
    queryClient.setQueryData<Conversation[]>(CONVERSATIONS_QUERY_KEY, (previous = []) => [
      ...previous.filter((item) => item.id !== conversation.id),
      conversation,
    ]);
    // History is a convenience: a failed write must not block building or saving.
    saveConversation(conversation).catch(() => undefined);
  };

  /** Runs one step against the model or the store and applies its result. */
  const applyTurn = async (
    history: ConversationMessage[],
    step: (context: TurnContext) => Promise<TurnResult>,
  ) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setIsBusy(true);
    setRetry(null);
    setMessages(history);
    try {
      const result = await step({ conversationId: initial.id, scope, scopeName, holdings });
      const nextMessages = [...history, result.reply];
      setMessages(nextMessages);
      setTurn(result.state);
      setRetry(result.retry ?? null);
      if (result.saved) void queryClient.invalidateQueries({ queryKey: TOOLS_QUERY_KEY });
      storeConversation(nextMessages, result.state);
    } finally {
      busyRef.current = false;
      setIsBusy(false);
    }
  };

  const submit = () => {
    const trimmed = prompt.trim();
    if (!trimmed || busyRef.current) return;
    setPrompt("");
    const history: ConversationMessage[] = [
      ...messages,
      { role: "user", content: trimmed, createdAt: new Date().toISOString() },
    ];
    void applyTurn(history, (context) => runTurn(trimmed, turn, context, TURN_DEPS));
  };

  const handleRetry = () => {
    if (!retry) return;
    // The prompt is already in the history; a retry does not repeat it.
    void applyTurn(messages, (context) =>
      retry.kind === "save"
        ? retrySave(retry, turn, context, TURN_DEPS)
        : runTurn(retry.prompt, turn, context, TURN_DEPS),
    );
  };

  return (
    <Page>
      <PageHeader
        heading={definition ? definition.title : "New tool"}
        text="Describe a tool. It is built against your holdings and saved to Custom Tools."
        actions={
          <>
            {/* Full selector from sm up; the compact one keeps the title readable on phones. */}
            <AccountScopeSelector
              value={scope}
              onChange={setScope}
              triggerVariant="input"
              className="w-auto min-w-55 max-sm:hidden"
            />
            <AccountScopeSelector
              value={scope}
              onChange={setScope}
              triggerVariant="icon"
              className="sm:hidden"
            />
          </>
        }
      />
      <PageContent className="space-y-6">
        <BackToCustomTools />

        <section aria-label="Chat" className="space-y-4">
          <ChatHistory messages={messages} isGenerating={isBusy} />
          {retry && !isBusy && (
            <Alert variant="destructive" data-testid="turn-retry">
              <Icons.AlertCircle className="size-4" />
              <AlertTitle>
                {retry.kind === "save"
                  ? "The change was not saved"
                  : "The request did not complete"}
              </AlertTitle>
              <AlertDescription className="space-y-2">
                <p>
                  {definition
                    ? "The preview below still shows the last saved version."
                    : "Nothing has been saved yet."}
                </p>
                <Button size="sm" variant="outline" data-testid="retry-turn" onClick={handleRetry}>
                  {retry.kind === "save" ? "Retry saving" : "Retry"}
                </Button>
              </AlertDescription>
            </Alert>
          )}
          <ChatComposer
            prompt={prompt}
            setPrompt={setPrompt}
            hasDefinition={definition !== null}
            isGenerating={isBusy}
            isDisabled={isHoldingsLoading || isArchived}
            onSubmit={submit}
          />
        </section>

        {definition ? (
          isHoldingsLoading ? (
            <div className="text-muted-foreground flex items-center gap-2 text-sm">
              <Spinner className="size-4" /> Loading holdings…
            </div>
          ) : (
            <div className="space-y-3">
              {toolId && !retry && (
                <div
                  className="text-muted-foreground flex flex-wrap items-center justify-end gap-x-3 gap-y-1 text-sm"
                  data-testid="saved-status"
                >
                  <span className="flex items-center gap-1">
                    {isArchived ? (
                      "Archived. Open the tool to restore it before changing it."
                    ) : (
                      <>
                        <Icons.Check className="size-4" /> Saved to Custom Tools
                      </>
                    )}
                  </span>
                  <Button
                    variant="link"
                    className="h-auto min-h-0 p-0"
                    data-testid="open-saved-tool"
                    onClick={() => navigate(`/app-studio/${toolId}`)}
                  >
                    Open tool
                  </Button>
                </div>
              )}
              <StressPreview
                definition={definition}
                holdings={holdings}
                scopeName={scopeName}
                shockPercent={currentShock}
                onShockChange={(value) => setTurn((state) => ({ ...state, shockPercent: value }))}
              />
            </div>
          )
        ) : (
          <div className="text-muted-foreground rounded-lg border border-dashed p-8 text-center text-sm">
            No preview yet. The tool appears here once it is built and saved.
          </div>
        )}
      </PageContent>
    </Page>
  );
}

/**
 * Creation workspace: `/app-studio/new?conversation=<id>`. `&tool=<id>` seeds
 * a new conversation from a saved tool so it can be refined.
 */
export default function AppStudioWorkspacePage() {
  const [searchParams] = useSearchParams();
  const conversationId = searchParams.get("conversation");
  const seedToolId = searchParams.get("tool");
  const conversationsQuery = useQuery({
    queryKey: CONVERSATIONS_QUERY_KEY,
    queryFn: listConversations,
  });
  const toolsQuery = useQuery({ queryKey: TOOLS_QUERY_KEY, queryFn: listTools });

  if (!conversationId) return <Navigate to={newConversationPath()} replace />;

  if (conversationsQuery.isLoading || toolsQuery.isLoading) {
    return (
      <Page>
        <PageHeader heading="New tool" />
        <PageContent>
          <div className="text-muted-foreground flex items-center gap-2 text-sm">
            <Spinner className="size-4" /> Loading conversation…
          </div>
        </PageContent>
      </Page>
    );
  }

  const tools = toolsQuery.data ?? [];
  const seedTool = tools.find((tool) => tool.id === seedToolId);
  const initial: Conversation = conversationsQuery.data?.find(
    (conversation) => conversation.id === conversationId,
  ) ?? {
    id: conversationId,
    toolId: seedTool?.id,
    messages: [],
    definition: seedTool?.definition,
    shockPercent: seedTool?.definition.control.initialPercent,
    scope: seedTool?.scope,
    updatedAt: new Date().toISOString(),
  };

  return <Workspace key={conversationId} initial={initial} tools={tools} />;
}
