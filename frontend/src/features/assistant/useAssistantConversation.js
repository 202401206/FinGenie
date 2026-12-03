import { useLayoutEffect, useMemo } from "react";
import { createConversation } from "./conversation.js";

export function useAssistantConversation(
  accountId,
  workspaceId,
  documentId,
  { version, cooldown } = {},
) {
  const rateLimit = useMemo(() => ({ accountId, retryAt: 0 }), [accountId]);
  const conversation = useMemo(
    () =>
      createConversation(
        cooldown ?? rateLimit,
        documentId ? workspaceId : null,
        version,
      ),
    [cooldown, rateLimit, workspaceId, documentId, version],
  );

  useLayoutEffect(() => {
    const unsubscribe = cooldown?.subscribe(conversation.syncCooldown);
    conversation.syncCooldown();
    return () => {
      unsubscribe?.();
      conversation.clear();
    };
  }, [conversation, cooldown]);
  return conversation;
}
