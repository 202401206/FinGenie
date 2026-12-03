import {
  describeChatError,
  isValidQuestion,
  messageLength,
} from "./chatService.js";

export const CHAT_TITLE_LIMIT = 80;
const EMPTY_TURNS = [];
const ACTIVITY_LIMIT = 24;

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

export function completedHistory(turns) {
  const history = [];
  let remaining = 12_000;
  for (let i = turns.length - 1; i >= 0 && history.length < 20; i--) {
    const turn = turns[i];
    if (turn.status !== "answered" || !turn.response?.text) continue;
    const user = Array.from(turn.message.trim()).slice(0, 4000);
    const assistant = Array.from(turn.response.text.trim()).slice(0, 4000);
    const length = user.length + assistant.length;
    if (length > remaining) break;
    if (!user.length || !assistant.length) continue;
    history.unshift(
      { role: "user", content: user.join("") },
      { role: "assistant", content: assistant.join("") },
    );
    remaining -= length;
  }
  return history;
}

// One request and cooldown per workspace view. Completion always targets the
// originating chat, even if the user has opened another transcript.
export function createConversation(rateLimit, workspaceId, version = "1.0") {
  const v2 = version === "2.0";
  const deadline = () => rateLimit.getSnapshot?.() ?? rateLimit.retryAt;
  const listeners = new Set();
  let snapshot = {
    chats: [],
    activeId: null,
    pendingChatId: null,
    blocked: null,
    retryAt: deadline(),
  };
  let activeRequest = null;
  let nextChatId = 0;
  let nextTurnId = 0;
  let revision = 0;

  function publish(changes) {
    snapshot = { ...snapshot, ...changes, retryAt: deadline() };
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
          item.id === turn.id ? { ...item, ...result } : item,
        ),
      })),
      pendingChatId: null,
    });
  }

  async function complete(request, turn, ask) {
    try {
      const signal = request.controller.signal;
      const response = await (v2
        ? ask(turn.message, signal, {
            history: request.history,
            onProgress(progress) {
              if (activeRequest !== request) return;
              const activity = request.activity;
              if (activity.at(-1) === progress) return;
              request.activity = [
                ...activity.slice(1 - ACTIVITY_LIMIT),
                progress,
              ];
              publish({
                chats: replaceChat(request.chatId, (chat) => ({
                  ...chat,
                  turns: chat.turns.map((item) =>
                    item.id === turn.id
                      ? { ...item, activity: request.activity }
                      : item,
                  ),
                })),
              });
            },
          })
        : ask(turn.message, signal));
      if (activeRequest !== request) return;
      activeRequest = null;
      finishTurn(request.chatId, turn, {
        status: "answered",
        response,
        ...(v2 && { revision: ++revision }),
      });
    } catch (error) {
      if (activeRequest !== request) return;
      activeRequest = null;
      const failure = describeChatError(error);
      if (rateLimit.extend) rateLimit.extend(failure.retryAt);
      else rateLimit.retryAt = Math.max(rateLimit.retryAt, failure.retryAt);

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
    if (deadline() > Date.now()) {
      if (snapshot.retryAt !== deadline()) publish({});
      return false;
    }

    const current = snapshot.chats.find(
      (chat) => chat.id === snapshot.activeId,
    );
    const turns = current?.turns ?? EMPTY_TURNS;
    const index = previous ? turns.indexOf(previous) : turns.length;
    const prefix = turns.slice(0, index);
    const branch = v2 && index < turns.length - 1;
    const chatId = branch || !current ? ++nextChatId : current.id;
    const turn = {
      id: previous && !branch ? previous.id : ++nextTurnId,
      message,
      status: "pending",
    };
    if (keepAnswer && previous?.response) {
      turn.response = previous.response;
      if (v2) turn.revision = previous.revision;
    }
    const request = {
      chatId,
      turn,
      controller: new AbortController(),
      history: v2 ? completedHistory(prefix) : null,
      activity: [],
    };
    activeRequest = request;
    const chats =
      branch || !current
        ? [
            { id: chatId, title: null, turns: [...prefix, turn] },
            ...snapshot.chats,
          ]
        : replaceChat(chatId, (chat) => ({
            ...chat,
            turns: [...prefix, turn, ...turns.slice(index + 1)],
          }));
    publish({ chats, activeId: chatId, pendingChatId: chatId });
    void complete(request, turn, ask);
    return true;
  }

  function cancelRequest() {
    const request = activeRequest;
    activeRequest = null;
    request?.controller.abort();
    return request;
  }

  return {
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    syncCooldown() {
      if (snapshot.retryAt !== deadline()) publish({});
    },
    stop() {
      const request = cancelRequest();
      if (!request) return;
      finishTurn(request.chatId, request.turn, {
        status: "failed",
        failure: { message: "Generation stopped.", retryable: true },
      });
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
