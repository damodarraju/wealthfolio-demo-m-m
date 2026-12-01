import {
  Badge,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Icons,
  Spinner,
  Textarea,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@wealthfolio/ui";
import { Mic } from "lucide-react";

interface ChatComposerProps {
  prompt: string;
  setPrompt: (value: string) => void;
  hasDefinition: boolean;
  isGenerating: boolean;
  /** Blocks sending while the data a turn needs is not ready. */
  isDisabled?: boolean;
  onSubmit: () => void;
}

/**
 * One bordered composer: the message above a compact toolbar. Data source and
 * voice input are placeholders; only Send does anything.
 */
export function ChatComposer({
  prompt,
  setPrompt,
  hasDefinition,
  isGenerating,
  isDisabled = false,
  onSubmit,
}: ChatComposerProps) {
  return (
    <form
      className="space-y-2"
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit();
      }}
    >
      <div
        data-testid="chat-composer"
        className="bg-input-bg dark:bg-input/30 focus-within:outline-ring overflow-hidden rounded-lg border focus-within:outline-2 focus-within:outline-offset-2"
      >
        <Textarea
          data-testid="studio-prompt"
          aria-label="Message"
          value={prompt}
          onChange={(event) => setPrompt(event.target.value)}
          placeholder={
            hasDefinition
              ? "Refine the tool, e.g. “Add a breakdown by holding”"
              : "e.g. “Build a tool that shows what happens if stocks fall 10%”"
          }
          rows={2}
          className="min-h-16 resize-none rounded-none border-0 bg-transparent shadow-none focus-visible:outline-0 dark:bg-transparent"
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              onSubmit();
            }
          }}
        />

        <div
          data-testid="composer-toolbar"
          className="flex flex-wrap items-center justify-between gap-2 px-2 pb-2"
        >
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button type="button" variant="ghost" size="sm" data-testid="add-data-source" />
              }
            >
              <Icons.Plus className="size-4" /> Add data source
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="min-w-72">
              <DropdownMenuGroup>
                <DropdownMenuLabel>Data sources</DropdownMenuLabel>
                <DropdownMenuItem closeOnClick={false} className="justify-between">
                  <span className="flex items-center gap-2">
                    <Icons.Database /> Wealthfolio holdings
                  </span>
                  <Badge variant="secondary">Current</Badge>
                </DropdownMenuItem>
              </DropdownMenuGroup>
              <DropdownMenuSeparator />
              <DropdownMenuItem disabled>Connect another source · Coming soon</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          <div className="ms-auto flex items-center gap-2">
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    data-testid="voice-input"
                    aria-label="Voice input"
                    aria-disabled="true"
                    className="text-muted-foreground cursor-not-allowed"
                  />
                }
              >
                <Mic className="size-4" />
              </TooltipTrigger>
              <TooltipContent>Voice input unavailable</TooltipContent>
            </Tooltip>
            <Button
              type="submit"
              size="sm"
              data-testid="send-message"
              disabled={isGenerating || isDisabled || prompt.trim().length === 0}
            >
              {isGenerating && <Spinner className="size-4" />}
              {isGenerating ? (hasDefinition ? "Refining…" : "Building…") : "Send"}
            </Button>
          </div>
        </div>
      </div>

      {isGenerating && hasDefinition && (
        <p className="text-muted-foreground text-sm">The last working preview stays live below.</p>
      )}
    </form>
  );
}
