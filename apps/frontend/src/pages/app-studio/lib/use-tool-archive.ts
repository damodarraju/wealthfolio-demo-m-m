import { useMutation, useQueryClient } from "@tanstack/react-query";

import { setToolArchived, TOOLS_QUERY_KEY, type SavedTool } from "./tools-client";

/**
 * Archive / restore for one tool. The cached list is updated from the server's
 * answer only, so a failed request leaves the tool where it was.
 */
export function useToolArchive(options: { onDone?: (tool: SavedTool) => void } = {}) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: setToolArchived,
    onSuccess: (saved) => {
      queryClient.setQueryData<SavedTool[]>(TOOLS_QUERY_KEY, (previous = []) =>
        previous.map((tool) =>
          tool.id === saved.id ? { ...tool, archivedAt: saved.archivedAt } : tool,
        ),
      );
      void queryClient.invalidateQueries({ queryKey: TOOLS_QUERY_KEY });
      options.onDone?.(saved);
    },
  });
}
