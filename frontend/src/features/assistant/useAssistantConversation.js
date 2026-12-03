import { useLayoutEffect, useMemo } from "react";
import { createConversation } from "./conversation.js";

export function useAssistantConversation(accountId, workspaceId, documentId) {
  const rateLimit = useMemo(() => ({ accountId, retryAt: 0 }), [accountId]);
  const conversation = useMemo(
    () => createConversation(rateLimit, documentId ? workspaceId : null),
    [rateLimit, workspaceId, documentId],
  );

  useLayoutEffect(() => () => conversation.clear(), [conversation]);
  return conversation;
}
