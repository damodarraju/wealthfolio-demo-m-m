import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Icons,
  Skeleton,
  useDateFormatting,
} from "@wealthfolio/ui";

import type { SavedTool } from "../lib/tools-client";

interface SavedToolsListProps {
  tools: SavedTool[];
  /** Which list this is; archived rows offer Restore instead of the menu. */
  view: "active" | "archived";
  isLoading: boolean;
  /** Tool whose archive or restore request is in flight. */
  pendingToolId?: string;
  onOpen: (tool: SavedTool) => void;
  onRefine: (tool: SavedTool) => void;
  onArchive: (tool: SavedTool) => void;
  onRestore: (tool: SavedTool) => void;
}

/**
 * Custom tools: saved App Studio definitions, discoverable outside chat.
 * Opening one goes to the tool's own page, which loads current holdings and
 * recalculates locally — no model call.
 */
export function SavedToolsList({
  tools,
  view,
  isLoading,
  pendingToolId,
  onOpen,
  onRefine,
  onArchive,
  onRestore,
}: SavedToolsListProps) {
  const dateFormatting = useDateFormatting();
  const isArchivedView = view === "archived";

  return (
    <Card data-testid={isArchivedView ? "archived-tools" : "custom-tools"}>
      <CardHeader>
        <CardTitle>{isArchivedView ? "Archived tools" : "Saved tools"}</CardTitle>
        <CardDescription>
          {isArchivedView
            ? "Archived tools keep their definition and chat history. Restore one to use it again."
            : "Saved tools run against your current holdings when opened — no AI call needed."}
        </CardDescription>
      </CardHeader>
      <CardContent>
        {isLoading ? (
          <Skeleton className="h-10 w-full" />
        ) : tools.length === 0 ? (
          <p className="text-muted-foreground text-sm">
            {isArchivedView
              ? "No archived tools."
              : "No saved tools yet. Press “New tool” and describe what you need; it is saved for you."}
          </p>
        ) : (
          <ul className="divide-y">
            {tools.map((tool) => (
              <li
                key={tool.id}
                data-testid={`tool-row-${tool.id}`}
                className="flex items-center justify-between gap-3 py-2"
              >
                <div className="min-w-0">
                  <span className="block truncate text-sm font-medium">{tool.name}</span>
                  <div className="text-muted-foreground text-xs">
                    {tool.archivedAt
                      ? `Archived ${dateFormatting.formatDateTime(tool.archivedAt)}`
                      : `Starts at a ${tool.definition.control.initialPercent}% decline · ${
                          tool.definition.views.some((v) => v.kind === "holdingsBreakdown")
                            ? "with holdings breakdown"
                            : "summary only"
                        }`}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <Button
                    size="sm"
                    variant="outline"
                    data-testid={`open-tool-${tool.id}`}
                    onClick={() => onOpen(tool)}
                  >
                    Open <Icons.ArrowRight className="ms-1 size-4 rtl:rotate-180" />
                  </Button>
                  {isArchivedView ? (
                    <Button
                      size="sm"
                      variant="outline"
                      data-testid={`restore-tool-${tool.id}`}
                      disabled={pendingToolId === tool.id}
                      onClick={() => onRestore(tool)}
                    >
                      Restore
                    </Button>
                  ) : (
                    <DropdownMenu>
                      <DropdownMenuTrigger
                        render={<Button variant="ghost" size="icon-xs" />}
                        data-testid={`tool-actions-${tool.id}`}
                        aria-label={`Actions for ${tool.name}`}
                      >
                        <Icons.MoreVertical className="size-4" />
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="min-w-56">
                        <DropdownMenuItem onClick={() => onOpen(tool)}>Open</DropdownMenuItem>
                        <DropdownMenuItem onClick={() => onRefine(tool)}>Refine</DropdownMenuItem>
                        <DropdownMenuItem disabled className="justify-between">
                          <span>Duplicate</span>
                          <Badge variant="outline">Coming soon</Badge>
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                          disabled={pendingToolId === tool.id}
                          onClick={() => onArchive(tool)}
                        >
                          Archive
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
