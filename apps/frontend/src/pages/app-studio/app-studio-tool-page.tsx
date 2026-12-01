import {
  Alert,
  AlertDescription,
  AlertTitle,
  Badge,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Icons,
  Page,
  PageContent,
  PageHeader,
  Spinner,
  useDateFormatting,
} from "@wealthfolio/ui";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";

import { AccountScopeSelector } from "@/components/account-filter-selector";
import { useAccounts } from "@/hooks/use-accounts";
import { useHoldings } from "@/hooks/use-holdings";
import { usePortfolios } from "@/hooks/use-portfolios";
import { useAccountScopeStore } from "@/lib/account-scope-store";
import { AccountPurpose } from "@/lib/constants";
import type { AccountScope } from "@/lib/types";

import { StressPreview } from "./components/stress-preview";
import { CONVERSATIONS_QUERY_KEY, listConversations, refinePath } from "./lib/conversations-client";
import { listTools, TOOLS_QUERY_KEY, type SavedTool } from "./lib/tools-client";
import { useToolArchive } from "./lib/use-tool-archive";

export function useScopeName(scope: AccountScope): string {
  const { accounts } = useAccounts({ accountPurpose: AccountPurpose.HOLDINGS });
  const { data: portfolios = [] } = usePortfolios();
  return useMemo(() => {
    if (scope.type === "account") {
      return accounts.find((a) => a.id === scope.accountId)?.name ?? "Selected account";
    }
    if (scope.type === "portfolio") {
      return portfolios.find((p) => p.id === scope.portfolioId)?.name ?? "Selected portfolio";
    }
    if (scope.type === "accounts") return `${scope.accountIds.length} accounts`;
    return "All accounts";
  }, [scope, accounts, portfolios]);
}

function ToolRunner({ tool }: { tool: SavedTool }) {
  const navigate = useNavigate();
  const scope = useAccountScopeStore((state) => state.scope);
  const setScope = useAccountScopeStore((state) => state.setScope);
  const { holdings, isLoading } = useHoldings(scope);
  const scopeName = useScopeName(scope);
  const [shockPercent, setShockPercent] = useState(tool.definition.control.initialPercent);
  const dateFormatting = useDateFormatting();
  // Archiving leaves the page; restoring stays on it.
  const archive = useToolArchive({
    onDone: (saved) => {
      if (saved.archivedAt) navigate("/app-studio");
    },
  });
  // Refine is the only thing here that touches chat history; the tool itself
  // renders from its saved definition whether or not this query succeeds.
  const conversationsQuery = useQuery({
    queryKey: CONVERSATIONS_QUERY_KEY,
    queryFn: listConversations,
  });

  // The scope selection is session-only, so a tool opened by URL or after a
  // restart starts from the scope it was saved with.
  // Once per tool: a later refetch must not undo the analyst's selection.
  const scopeRestoredRef = useRef(false);
  useEffect(() => {
    if (scopeRestoredRef.current) return;
    scopeRestoredRef.current = true;
    if (tool.scope) setScope(tool.scope);
  }, [tool.scope, setScope]);

  return (
    <Page>
      <PageHeader
        heading={tool.name}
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
            {!tool.archivedAt && (
              <Button
                variant="outline"
                data-testid="refine-tool"
                onClick={() => navigate(refinePath(tool, conversationsQuery.data ?? []))}
              >
                Refine
              </Button>
            )}
            <DropdownMenu>
              <DropdownMenuTrigger
                render={<Button variant="ghost" size="icon" />}
                data-testid="tool-page-actions"
                aria-label={`Actions for ${tool.name}`}
              >
                <Icons.MoreVertical className="size-4" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="min-w-56">
                <DropdownMenuItem disabled className="justify-between">
                  <span>Duplicate</span>
                  <Badge variant="outline">Coming soon</Badge>
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  data-testid="archive-or-restore"
                  disabled={archive.isPending}
                  onClick={() => archive.mutate({ id: tool.id, archived: !tool.archivedAt })}
                >
                  {tool.archivedAt ? "Restore" : "Archive"}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </>
        }
      />
      <PageContent className="space-y-4">
        <BackToCustomTools />
        {tool.archivedAt && (
          <Alert data-testid="archived-banner">
            <Icons.Info className="size-4" />
            <AlertTitle>This tool is archived</AlertTitle>
            <AlertDescription className="space-y-2">
              <p>
                Archived {dateFormatting.formatDateTime(tool.archivedAt)}. It is hidden from Custom
                Tools but keeps its definition and chat history. Restore it to use or refine it
                again.
              </p>
              <Button
                size="sm"
                variant="outline"
                data-testid="restore-tool"
                disabled={archive.isPending}
                onClick={() => archive.mutate({ id: tool.id, archived: false })}
              >
                Restore
              </Button>
            </AlertDescription>
          </Alert>
        )}
        {archive.isError && (
          <Alert variant="destructive" data-testid="archive-error">
            <Icons.AlertCircle className="size-4" />
            <AlertTitle>The tool was not changed</AlertTitle>
            <AlertDescription>{archive.error.message}</AlertDescription>
          </Alert>
        )}
        {isLoading ? (
          <div className="text-muted-foreground flex items-center gap-2 text-sm">
            <Spinner className="size-4" /> Loading holdings…
          </div>
        ) : (
          <StressPreview
            definition={tool.definition}
            holdings={holdings}
            scopeName={scopeName}
            showTitle={false}
            shockPercent={shockPercent}
            onShockChange={setShockPercent}
          />
        )}
      </PageContent>
    </Page>
  );
}

export function BackToCustomTools() {
  const navigate = useNavigate();
  return (
    <Button
      variant="link"
      className="h-auto min-h-0 p-0 has-[>svg]:px-0"
      data-testid="back-to-custom-tools"
      onClick={() => navigate("/app-studio")}
    >
      <Icons.ArrowLeft className="me-1 size-4 rtl:rotate-180" /> Back to Custom Tools
    </Button>
  );
}

/** A saved tool on its own page: `/app-studio/:toolId`. */
export default function AppStudioToolPage() {
  const { toolId } = useParams<{ toolId: string }>();
  const toolsQuery = useQuery({ queryKey: TOOLS_QUERY_KEY, queryFn: listTools });
  const tool = toolsQuery.data?.find((candidate) => candidate.id === toolId);

  if (tool) return <ToolRunner key={tool.id} tool={tool} />;

  if (toolsQuery.isLoading) {
    return (
      <Page>
        <PageHeader heading="Custom tool" />
        <PageContent>
          <div className="text-muted-foreground flex items-center gap-2 text-sm">
            <Spinner className="size-4" /> Loading tool…
          </div>
        </PageContent>
      </Page>
    );
  }

  return (
    <Page>
      <PageHeader heading={toolsQuery.isError ? "Could not load tool" : "Tool not found"} />
      <PageContent className="space-y-4">
        <p className="text-muted-foreground text-sm" data-testid="tool-not-found">
          {toolsQuery.isError
            ? "Saved tools could not be loaded. Check that the server is running, then reload."
            : "There is no saved tool at this address. It may have been deleted."}
        </p>
        <BackToCustomTools />
      </PageContent>
    </Page>
  );
}
