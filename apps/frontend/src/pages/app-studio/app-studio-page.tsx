import {
  Alert,
  AlertDescription,
  AlertTitle,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Icons,
  Page,
  PageContent,
  PageHeader,
} from "@wealthfolio/ui";
import { useQuery } from "@tanstack/react-query";
import { Navigate, useNavigate, useSearchParams } from "react-router-dom";

import { SavedToolsList } from "./components/saved-tools-list";
import {
  CONVERSATIONS_QUERY_KEY,
  listConversations,
  newConversationPath,
  refinePath,
} from "./lib/conversations-client";
import { listTools, TOOLS_QUERY_KEY } from "./lib/tools-client";
import { useToolArchive } from "./lib/use-tool-archive";

/**
 * Custom tools: the list of saved App Studio tools and the entry point for
 * creating one. Each tool opens on its own page (`/app-studio/:toolId`); the
 * chat workspace lives at `/app-studio/new`.
 */
export default function AppStudioPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const archive = useToolArchive();
  const toolsQuery = useQuery({ queryKey: TOOLS_QUERY_KEY, queryFn: listTools });
  const conversationsQuery = useQuery({
    queryKey: CONVERSATIONS_QUERY_KEY,
    queryFn: listConversations,
  });

  // Links from before tools had their own route.
  const legacyToolId = searchParams.get("tool");
  if (legacyToolId) return <Navigate to={`/app-studio/${legacyToolId}`} replace />;

  const tools = toolsQuery.data ?? [];
  const activeTools = tools.filter((tool) => !tool.archivedAt);
  const archivedTools = tools.filter((tool) => tool.archivedAt);
  // The view lives in the URL so a reload or a shared link keeps it.
  const view = searchParams.get("view") === "archived" ? "archived" : "active";
  const conversations = conversationsQuery.data ?? [];
  // Conversations that were never saved as a tool, newest first.
  const drafts = conversations
    .filter((conversation) => conversation.messages.length > 0 && !conversation.toolId)
    .reverse();

  return (
    <Page>
      <PageHeader
        heading="Custom tools"
        text="Tools you built with chat. Each one runs against your current holdings."
        actions={
          <Button data-testid="new-tool" onClick={() => navigate(newConversationPath())}>
            <Icons.Plus className="me-1 size-4" /> New tool
          </Button>
        }
      />
      <PageContent className="space-y-6">
        <div className="flex items-center gap-2" role="group" aria-label="Tools shown">
          <Button
            size="sm"
            variant={view === "active" ? "secondary" : "ghost"}
            aria-pressed={view === "active"}
            data-testid="view-active"
            onClick={() => setSearchParams({})}
          >
            Active ({activeTools.length})
          </Button>
          <Button
            size="sm"
            variant={view === "archived" ? "secondary" : "ghost"}
            aria-pressed={view === "archived"}
            data-testid="view-archived"
            onClick={() => setSearchParams({ view: "archived" })}
          >
            Archived ({archivedTools.length})
          </Button>
        </div>

        {archive.isError && (
          <Alert variant="destructive" data-testid="archive-error">
            <Icons.AlertCircle className="size-4" />
            <AlertTitle>The tool was not changed</AlertTitle>
            <AlertDescription>{archive.error.message}</AlertDescription>
          </Alert>
        )}

        <SavedToolsList
          tools={view === "archived" ? archivedTools : activeTools}
          view={view}
          isLoading={toolsQuery.isLoading}
          pendingToolId={archive.isPending ? archive.variables.id : undefined}
          onOpen={(tool) => navigate(`/app-studio/${tool.id}`)}
          onRefine={(tool) => navigate(refinePath(tool, conversations))}
          onArchive={(tool) => archive.mutate({ id: tool.id, archived: true })}
          onRestore={(tool) => archive.mutate({ id: tool.id, archived: false })}
        />

        {view === "active" && drafts.length > 0 && (
          <Card data-testid="draft-conversations">
            <CardHeader>
              <CardTitle>Drafts</CardTitle>
              <CardDescription>
                Conversations that have not been saved as a tool yet.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <ul className="divide-y">
                {drafts.map((draft) => (
                  <li key={draft.id} className="flex items-center justify-between gap-3 py-2">
                    <div className="min-w-0">
                      <span className="block truncate text-sm font-medium">
                        {draft.definition?.title ?? draft.messages[0].content}
                      </span>
                      <div className="text-muted-foreground text-xs">
                        {draft.messages.length} messages
                      </div>
                    </div>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => navigate(`/app-studio/new?conversation=${draft.id}`)}
                    >
                      Continue
                    </Button>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        )}
      </PageContent>
    </Page>
  );
}
