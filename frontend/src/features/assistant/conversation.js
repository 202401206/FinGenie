import { describeChatError, isValidQuestion } from "./chatService.js";

// The owner holds one cooldown across workspace changes because the AI allowance
// is shared across an account. Turns belong only to this conversation's workspace.
export function createConversation(rateLimit, workspaceId) {
  const listeners = new Set();
  let snapshot = {
    turns: [],
    pending: false,
    blocked: null,
    retryAt: rateLimit.retryAt,
  };
  let activeRequest = null;
  let nextId = 0;

  function publish(changes) {
    snapshot = { ...snapshot, ...changes, retryAt: rateLimit.retryAt };
    listeners.forEach((listener) => listener());
  }

  function updateTurn(id, changes) {
    return snapshot.turns.map((turn) =>
      turn.id === id ? { ...turn, ...changes } : turn,
    );
  }

  async function complete(turn, ask, request) {
    try {
      const response = await ask(turn.message, request.signal);
      if (activeRequest !== request) return;
      activeRequest = null;
      publish({
        turns: updateTurn(turn.id, { status: "answered", response }),
        pending: false,
      });
    } catch (error) {
      if (activeRequest !== request) return;
      activeRequest = null;
      const failure = describeChatError(error);
      rateLimit.retryAt = Math.max(rateLimit.retryAt, failure.retryAt);

      if (failure.block) {
        publish({ turns: [], pending: false, blocked: failure });
      } else {
        publish({
          turns: updateTurn(turn.id, { status: "failed", failure }),
          pending: false,
        });
      }
    }
  }

  function start(message, ask, previous) {
    if (
      !workspaceId ||
      activeRequest ||
      snapshot.blocked ||
      !isValidQuestion(message)
    ) {
      return false;
    }
    if (rateLimit.retryAt > Date.now()) {
      if (snapshot.retryAt !== rateLimit.retryAt) publish({});
      return false;
    }

    const request = new AbortController();
    activeRequest = request;
    const turn = { id: previous?.id ?? ++nextId, message, status: "pending" };
    publish({
      turns: previous
        ? snapshot.turns.map((item) => (item.id === previous.id ? turn : item))
        : [...snapshot.turns, turn],
      pending: true,
    });
    void complete(turn, ask, request);
    return true;
  }

  return {
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    send(message, ask) {
      return start(message, ask);
    },
    retry(id, ask) {
      const turn = snapshot.turns.find((item) => item.id === id);
      if (turn?.status !== "failed" || !turn.failure.retryable) return false;
      return start(turn.message, ask, turn);
    },
    clear() {
      const request = activeRequest;
      activeRequest = null;
      request?.abort();
      publish({ turns: [], pending: false });
    },
  };
}
