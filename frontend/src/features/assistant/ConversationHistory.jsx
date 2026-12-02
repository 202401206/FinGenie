import React, { useLayoutEffect, useRef, useState } from "react";
import { AssistantIcon } from "./AssistantIcon.jsx";
import { CHAT_TITLE_LIMIT, chatTitle } from "./conversation.js";
import { messageLength } from "./chatService.js";
import "./ConversationHistory.css";

export function ConversationHistory({
  open,
  closeRef,
  chats,
  activeId,
  pendingChatId,
  onClose,
  onNew,
  onSelect,
  onRename,
  onDelete,
}) {
  return (
    <aside
      id="fg-chat-history"
      className="fg-chat-history"
      aria-labelledby="fg-chat-history-title"
      hidden={!open}
    >
      {open && (
        <HistoryContents
          closeRef={closeRef}
          chats={chats}
          activeId={activeId}
          pendingChatId={pendingChatId}
          onClose={onClose}
          onNew={onNew}
          onSelect={onSelect}
          onRename={onRename}
          onDelete={onDelete}
        />
      )}
    </aside>
  );
}

function HistoryContents({
  closeRef,
  chats,
  activeId,
  pendingChatId,
  onClose,
  onNew,
  onSelect,
  onRename,
  onDelete,
}) {
  const [action, setAction] = useState(null);
  const [name, setName] = useState("");
  const actionRef = useRef(null);
  const newRef = useRef(null);
  const listRef = useRef(null);
  const returnToRef = useRef(null);
  const nameTooLong = messageLength(name.trim()) > CHAT_TITLE_LIMIT;

  useLayoutEffect(() => {
    if (action) {
      actionRef.current?.focus({ preventScroll: true });
      if (action.kind === "rename") actionRef.current?.select();
    } else if (returnToRef.current) {
      const selector = `[data-chat-id="${returnToRef.current}"] .fg-chat-history-select`;
      const target = listRef.current?.querySelector(selector) ?? newRef.current;
      target?.focus();
      returnToRef.current = null;
    }
  }, [action]);

  function startAction(chat, kind) {
    returnToRef.current = chat.id;
    setName(chatTitle(chat));
    setAction({ id: chat.id, kind });
  }

  function finishAction() {
    setAction(null);
  }

  return (
    <>
      <div className="fg-chat-history-header">
        <h2 id="fg-chat-history-title">Chat history</h2>
        <button
          ref={closeRef}
          type="button"
          className="fg-chat-quiet fg-chat-icon-button"
          onClick={onClose}
          aria-label="Collapse chat history"
          title="Collapse chat history"
        >
          <AssistantIcon name="close" size={17} />
        </button>
      </div>
      <button
        ref={newRef}
        type="button"
        className="fg-chat-history-new"
        onClick={onNew}
      >
        <AssistantIcon name="plus" size={17} />
        New chat
      </button>
      {chats.length > 0 ? (
        <ul className="fg-chat-history-list" ref={listRef}>
          {chats.map((chat) => {
            const title = chatTitle(chat);
            const selected = chat.id === activeId;
            const currentAction = action?.id === chat.id ? action.kind : null;
            return (
              <li
                key={chat.id}
                className="fg-chat-history-item"
                data-active={selected}
                data-chat-id={chat.id}
              >
                {currentAction === "rename" ? (
                  <form
                    className="fg-chat-history-action"
                    onSubmit={(event) => {
                      event.preventDefault();
                      if (onRename(chat.id, name)) finishAction();
                    }}
                    onKeyDown={(event) => {
                      if (event.key === "Escape") {
                        event.preventDefault();
                        finishAction();
                      }
                    }}
                  >
                    <input
                      ref={actionRef}
                      aria-label="Chat name"
                      aria-invalid={nameTooLong || undefined}
                      value={name}
                      onChange={(event) => setName(event.target.value)}
                    />
                    {nameTooLong && (
                      <p role="status">
                        Use up to {CHAT_TITLE_LIMIT} characters.
                      </p>
                    )}
                    <div className="fg-chat-history-action-buttons">
                      <button
                        className="fg-chat-quiet"
                        type="button"
                        onClick={finishAction}
                      >
                        Cancel
                      </button>
                      <button
                        className="fg-chat-quiet"
                        type="submit"
                        disabled={!name.trim() || nameTooLong}
                      >
                        Save
                      </button>
                    </div>
                  </form>
                ) : currentAction === "delete" ? (
                  <div
                    className="fg-chat-history-action"
                    role="group"
                    aria-label={`Delete ${title}`}
                  >
                    <p>Delete “{title}”?</p>
                    <div className="fg-chat-history-action-buttons">
                      <button
                        ref={actionRef}
                        className="fg-chat-quiet"
                        type="button"
                        onClick={finishAction}
                      >
                        Cancel
                      </button>
                      <button
                        className="fg-chat-quiet fg-chat-history-danger"
                        type="button"
                        onClick={() => {
                          onDelete(chat.id);
                          finishAction();
                        }}
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <button
                      type="button"
                      className="fg-chat-history-select"
                      aria-current={selected ? "true" : undefined}
                      title={title}
                      onClick={() => onSelect(chat.id)}
                    >
                      <AssistantIcon name="chat" size={16} />
                      <span>
                        <strong>{title}</strong>
                        {pendingChatId === chat.id && <small>Answering…</small>}
                      </span>
                    </button>
                    <button
                      type="button"
                      className="fg-chat-quiet fg-chat-icon-button"
                      aria-label={`Rename ${title}`}
                      title="Rename chat"
                      onClick={() => startAction(chat, "rename")}
                    >
                      <AssistantIcon name="edit" size={14} />
                    </button>
                    <button
                      type="button"
                      className="fg-chat-quiet fg-chat-icon-button"
                      aria-label={`Delete ${title}`}
                      title="Delete chat"
                      onClick={() => startAction(chat, "delete")}
                    >
                      <AssistantIcon name="trash" size={14} />
                    </button>
                  </>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="fg-chat-history-empty">
          Your chats appear here after you ask a question.
        </p>
      )}
      <p className="fg-chat-history-note">Temporary · This workspace only</p>
    </>
  );
}
