import {
  describeChatError,
  isValidQuestion,
  messageLength,
} from "./chatService.js";

export const CHAT_TITLE_LIMIT = 80;
const EMPTY_TURNS = [];

export function chatTitle(chat) {
  if (chat?.title) return chat.title;
  const message = chat?.turns[0]?.message.trim().replace(/\s+/g, " ");
  if (!message) return "New chat";
  const characters = Array.from(message);
  return characters.length <= 44
    ? message
    : characters.slice(0, 43).join("") + "…";
}

export function activeTurns(snapshot) {
  return (
    snapshot.chats.find((chat) => chat.id === snapshot.activeId)?.turns ??
    EMPTY_TURNS
  );
}

// One request and cooldown per workspace view. Completion always targets the
// originating chat, even if the user has opened another transcript.
export function createConversation(rateLimit, workspaceId) {
  const listeners = new Set();
  let snapshot = {
    chats: [],
    activeId: null,
    pendingChatId: null,
    blocked: null,
    retryAt: rateLimit.retryAt,
  };
  let activeRequest = null;
  let nextChatId = 0;
  let nextTurnId = 0;

  function publish(changes) {
    snapshot = { ...snapshot, ...changes, retryAt: rateLimit.retryAt };
    listeners.forEach((listener) => listener());
  }

  function replaceChat(chatId, update) {
    return snapshot.chats.map((chat) =>
      chat.id === chatId ? update(chat) : chat,
    );
  }

  function finishTurn(chatId, turn, result) {
    publish({
      chats: replaceChat(chatId, (chat) => ({
        ...chat,
        turns: chat.turns.map((item) =>
          item.id === turn.id ? { ...turn, ...result } : item,
        ),
      })),
      pendingChatId: null,
    });
  }

  async function complete(request, turn, ask) {
    try {
      const response = await ask(turn.message, request.controller.signal);
      if (activeRequest !== request) return;
      activeRequest = null;
      finishTurn(request.chatId, turn, { status: "answered", response });
    } catch (error) {
      if (activeRequest !== request) return;
      activeRequest = null;
      const failure = describeChatError(error);
      rateLimit.retryAt = Math.max(rateLimit.retryAt, failure.retryAt);

      if (failure.block) {
        publish({
          chats: [],
          activeId: null,
          pendingChatId: null,
          blocked: failure,
        });
      } else {
        finishTurn(request.chatId, turn, { status: "failed", failure });
      }
    }
  }

  function start(message, ask, previous, keepAnswer = false) {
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

    const chatId = snapshot.activeId ?? ++nextChatId;
    const request = { chatId, controller: new AbortController() };
    activeRequest = request;
    const turn = {
      id: previous?.id ?? ++nextTurnId,
      message,
      status: "pending",
    };
    if (keepAnswer && previous?.response) turn.response = previous.response;
    const chats =
      snapshot.activeId === null
        ? [{ id: chatId, title: null, turns: [turn] }, ...snapshot.chats]
        : replaceChat(chatId, (chat) => ({
            ...chat,
            turns: previous
              ? chat.turns.map((item) =>
                  item.id === previous.id ? turn : item,
                )
              : [...chat.turns, turn],
          }));
    publish({ chats, activeId: chatId, pendingChatId: chatId });
    void complete(request, turn, ask);
    return true;
  }

  function cancelRequest() {
    const request = activeRequest;
    activeRequest = null;
    request?.controller.abort();
  }

  return {
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    newChat() {
      if (snapshot.blocked || snapshot.activeId === null) return;
      publish({ activeId: null });
    },
    switchChat(id) {
      if (
        snapshot.activeId === id ||
        !snapshot.chats.some((chat) => chat.id === id)
      )
        return false;
      publish({ activeId: id });
      return true;
    },
    renameChat(id, title) {
      const name = title.trim();
      if (
        !name ||
        messageLength(name) > CHAT_TITLE_LIMIT ||
        !snapshot.chats.some((chat) => chat.id === id)
      ) {
        return false;
      }
      publish({ chats: replaceChat(id, (chat) => ({ ...chat, title: name })) });
      return true;
    },
    deleteChat(id) {
      const index = snapshot.chats.findIndex((chat) => chat.id === id);
      if (index < 0) return false;
      if (activeRequest?.chatId === id) cancelRequest();
      const chats = snapshot.chats.filter((chat) => chat.id !== id);
      const activeId =
        snapshot.activeId === id
          ? ((chats[index] ?? chats[index - 1])?.id ?? null)
          : snapshot.activeId;
      publish({
        chats,
        activeId,
        pendingChatId: activeRequest?.chatId ?? null,
      });
      return true;
    },
    send(message, ask) {
      return start(message, ask);
    },
    edit(id, message, ask) {
      const turn = activeTurns(snapshot).find((item) => item.id === id);
      if (!turn || turn.message === message) return false;
      return start(message, ask, turn);
    },
    retry(id, ask) {
      const turn = activeTurns(snapshot).find((item) => item.id === id);
      if (turn?.status !== "failed" || !turn.failure.retryable) return false;
      return start(turn.message, ask, turn, true);
    },
    regenerate(ask) {
      const turn = activeTurns(snapshot).findLast((item) => item.response);
      if (turn?.status !== "answered") return false;
      return start(turn.message, ask, turn, true);
    },
    clear() {
      cancelRequest();
      publish({ chats: [], activeId: null, pendingChatId: null });
    },
  };
}
