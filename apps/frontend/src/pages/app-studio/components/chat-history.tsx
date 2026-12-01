import { cn } from "@wealthfolio/ui";

import type { ConversationMessage } from "../lib/conversations-client";

interface ChatHistoryProps {
  messages: ConversationMessage[];
  isGenerating: boolean;
}

/** The conversation so far: prompts and responses in the order they happened. */
export function ChatHistory({ messages, isGenerating }: ChatHistoryProps) {
  if (messages.length === 0 && !isGenerating) {
    return (
      <p className="text-muted-foreground text-sm" data-testid="chat-history-empty">
        No messages yet. Describe the tool you need, for example a stress test that shows what
        happens if stocks fall 10%.
      </p>
    );
  }

  return (
    <ol role="log" aria-label="Conversation" data-testid="chat-history" className="space-y-3">
      {messages.map((message, index) => (
        <li
          key={`${message.createdAt}-${index}`}
          data-role={message.role}
          className={cn("flex", message.role === "user" ? "justify-end" : "justify-start")}
        >
          <div
            className={cn(
              "max-w-[85%] rounded-lg px-3 py-2 text-sm",
              message.role === "user" ? "bg-primary text-primary-foreground" : "bg-muted",
              message.tone === "error" && "text-destructive",
            )}
          >
            <span className="sr-only">{message.role === "user" ? "You: " : "App Studio: "}</span>
            {message.content}
          </div>
        </li>
      ))}
      {isGenerating && (
        <li className="flex justify-start">
          <div className="bg-muted text-muted-foreground rounded-lg px-3 py-2 text-sm">
            Working…
          </div>
        </li>
      )}
    </ol>
  );
}
