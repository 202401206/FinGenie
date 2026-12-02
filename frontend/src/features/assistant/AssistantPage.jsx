import React, {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { AssistantIcon } from "./AssistantIcon.jsx";
import { AssistantTurn } from "./AssistantTurn.jsx";
import { CALCULATIONS, DOCUMENT_LABELS, SUGGESTIONS } from "./catalog.js";
import {
  describeChatError,
  isValidQuestion,
  MESSAGE_LIMIT,
  messageLength,
  requestAssistantReply,
} from "./chatService.js";
import { DEMO_ERRORS, requestDemoReply } from "./demoChat.js";
import "./AssistantPage.css";

function documentStatus({
  blocked,
  workspaceId,
  document,
  documentError,
  loading,
  documentType,
}) {
  if (blocked) {
    return {
      title:
        blocked.block === "auth"
          ? "Sign in again to continue"
          : "Workspace unavailable",
      message: blocked.message,
      choose: blocked.block === "workspace",
    };
  }
  if (!workspaceId) {
    return {
      title: "Start with a document",
      message:
        "Upload a bank statement or select a saved bank statement or balance sheet from Recent Documents.",
      choose: true,
    };
  }
  if (loading && !document) {
    return {
      title: "Loading your document",
      message: "Checking the active workspace…",
    };
  }
  if (documentError) {
    const failure = describeChatError(documentError);
    return {
      title: "Document unavailable",
      message: failure.block
        ? failure.message
        : "FinGenie couldn’t load the active document. Try loading it again.",
      choose: failure.block !== "auth",
      retry: !failure.block,
    };
  }
  if (!document) {
    return {
      title: "No document in this workspace",
      message: "Choose another document or upload a new one.",
      choose: true,
    };
  }
  if (document.status !== "parsed") {
    return document.status === "failed"
      ? {
          title: "Document processing failed",
          message: "Choose another document or upload a new one.",
          choose: true,
        }
      : {
          title: "Your document is processing",
          message: "Try again once processing is complete.",
          retry: true,
          choose: true,
        };
  }
  if (!document.id) {
    return {
      title: "Document unavailable",
      message:
        "FinGenie couldn’t identify the active document. Try loading it again.",
      retry: true,
      choose: true,
    };
  }
  if (!Object.hasOwn(SUGGESTIONS, documentType)) {
    return {
      title: "Choose a supported document",
      message: "The assistant works with bank statements and balance sheets.",
      choose: true,
    };
  }
  return null;
}

function useRetrySeconds(retryAt) {
  const [, tick] = useState(0);
  const remaining = Math.max(0, Math.ceil((retryAt - Date.now()) / 1000));
  useEffect(() => {
    if (retryAt <= Date.now()) return;
    const timer = setInterval(() => {
      tick((value) => value + 1);
      if (retryAt <= Date.now()) clearInterval(timer);
    }, 1000);
    return () => clearInterval(timer);
  }, [retryAt]);
  return remaining;
}

function AssistantEmptyState({
  status,
  documentType,
  disabled,
  onSuggestion,
  onChooseDocument,
  onRetryDocument,
}) {
  return (
    <div className="fg-chat-empty">
      <div className="fg-chat-hero-icon">
        <AssistantIcon name={status ? "document" : "sparkle"} size={31} />
      </div>
      <h2>{status?.title ?? "What would you like to know?"}</h2>
      <p>
        {status?.message ??
          (documentType === "balance_sheet"
            ? "Explore liquidity and check whether your balance sheet reconciles."
            : "Explore money in, money out, and what’s left in your statement.")}
      </p>
      {status ? (
        <div className="fg-chat-empty-actions">
          {status.retry && (
            <button
              className="fg-chat-primary"
              type="button"
              onClick={onRetryDocument}
            >
              Reload document
            </button>
          )}
          {status.choose && (
            <button
              className={status.retry ? "fg-chat-quiet" : "fg-chat-primary"}
              type="button"
              onClick={onChooseDocument}
            >
              Upload / Recent Documents
              <AssistantIcon name="diagonal" size={16} />
            </button>
          )}
        </div>
      ) : (
        <div className="fg-chat-suggestions" aria-label="Suggested questions">
          {SUGGESTIONS[documentType].map((id) => {
            const item = CALCULATIONS[id];
            return (
              <button
                className="fg-chat-suggestion"
                key={id}
                type="button"
                disabled={disabled}
                onClick={(event) =>
                  onSuggestion(item.question, event.detail === 0)
                }
              >
                <span className="fg-chat-suggestion-icon">
                  <AssistantIcon name={item.icon} size={19} />
                </span>
                <span className="fg-chat-suggestion-title">{item.title}</span>
                <span className="fg-chat-suggestion-question">
                  {item.question}
                </span>
                <span className="fg-chat-suggestion-arrow">
                  <AssistantIcon name="diagonal" size={16} />
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function AssistantPage({
  conversation,
  workspaceId,
  document,
  documentType,
  loading,
  documentError,
  token,
  demo,
  onDemoDocumentChange,
  onChooseDocument,
  onRetryDocument,
}) {
  const { turns, pending, blocked, retryAt } = useSyncExternalStore(
    conversation.subscribe,
    conversation.getSnapshot,
    conversation.getSnapshot,
  );
  const [draft, setDraft] = useState("");
  const [scenario, setScenario] = useState("");
  const [atLatest, setAtLatest] = useState(true);
  const viewportRef = useRef(null);
  const composerRef = useRef(null);
  const followLatest = useRef(true);
  const seconds = useRetrySeconds(retryAt);
  const status = documentStatus({
    blocked,
    workspaceId,
    document,
    documentError,
    loading,
    documentType,
  });
  const activeDocument = blocked ? null : document;
  const available = !status && (demo || Boolean(token));
  const canAsk = available && !pending && seconds === 0;
  const length = messageLength(draft);

  useEffect(() => {
    if (blocked) setDraft("");
  }, [blocked]);

  useLayoutEffect(() => {
    const composer = composerRef.current;
    composer.style.height = "0px";
    composer.style.height = `${Math.min(composer.scrollHeight, 144)}px`;
  }, [draft]);

  useLayoutEffect(() => {
    const viewport = viewportRef.current;
    if (turns.length === 0) {
      viewport.scrollTop = 0;
      return;
    }
    const follow = () => {
      if (followLatest.current) viewport.scrollTop = viewport.scrollHeight;
    };
    follow();
    if (typeof ResizeObserver !== "function") return;
    const observer = new ResizeObserver(follow);
    observer.observe(viewport);
    return () => observer.disconnect();
  }, [turns]);

  function handleScroll() {
    if (turns.length === 0) return;
    const viewport = viewportRef.current;
    const nearBottom =
      viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight <= 64;
    followLatest.current = nearBottom;
    setAtLatest(nearBottom);
  }

  function jumpToLatest() {
    const viewport = viewportRef.current;
    followLatest.current = true;
    viewport.focus({ preventScroll: true });
    viewport.scrollTop = viewport.scrollHeight;
    setAtLatest(true);
  }

  function ask(message, signal) {
    return demo
      ? requestDemoReply({ type: documentType, message, signal, scenario })
      : requestAssistantReply({ workspaceId, token, message, signal });
  }

  function send(message, focusComposer = false) {
    if (!canAsk || !conversation.send(message, ask)) return;
    setDraft("");
    setScenario("");
    if (focusComposer) composerRef.current.focus({ preventScroll: true });
  }

  function retry(id, focusComposer) {
    if (!canAsk || !conversation.retry(id, ask)) return;
    setScenario("");
    if (focusComposer) composerRef.current.focus({ preventScroll: true });
  }

  function clear() {
    followLatest.current = true;
    setAtLatest(true);
    conversation.clear();
    setDraft("");
    setScenario("");
    if (available) composerRef.current.focus({ preventScroll: true });
  }

  function handleComposerKey(event) {
    if (
      event.key !== "Enter" ||
      event.shiftKey ||
      event.nativeEvent.isComposing
    )
      return;
    event.preventDefault();
    if (!event.repeat) send(draft);
  }

  return (
    <section className="fg-chat" aria-labelledby="fg-chat-title">
      <header className="fg-chat-header">
        <div className="fg-chat-header-inner">
          <div className="fg-chat-header-top">
            <span className="fg-chat-brand">
              <AssistantIcon name="sparkle" />
            </span>
            <h1 id="fg-chat-title">AI Financial Assistant</h1>
            {turns.length > 0 && (
              <button
                className="fg-chat-quiet fg-chat-clear"
                type="button"
                onClick={clear}
                aria-label="Clear conversation"
                title="Clear conversation"
              >
                <AssistantIcon name="trash" size={17} />
                <span>
                  Clear<span className="fg-chat-clear-long"> conversation</span>
                </span>
              </button>
            )}
          </div>
          <div className="fg-chat-context">
            <div className="fg-chat-context-file">
              <AssistantIcon name="document" size={19} />
              <div className="fg-chat-context-name">
                <strong title={activeDocument?.original_filename}>
                  {activeDocument?.original_filename ??
                    (loading ? "Loading document…" : "No active document")}
                </strong>
                {activeDocument && (
                  <span>
                    {[DOCUMENT_LABELS[documentType], activeDocument.currency]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                )}
              </div>
            </div>
            {!demo && activeDocument && (
              <button
                type="button"
                className="fg-chat-quiet fg-chat-change"
                onClick={onChooseDocument}
              >
                Change<span className="fg-chat-clear-long"> document</span>
              </button>
            )}
            {demo && <span className="fg-chat-sample">Demo · Sample data</span>}
          </div>
          {demo && (
            <div className="fg-chat-demo-controls">
              <label>
                Sample document
                <select
                  value={documentType}
                  onChange={(event) => onDemoDocumentChange(event.target.value)}
                >
                  {Object.entries(DOCUMENT_LABELS).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Next demo response
                <select
                  value={scenario}
                  onChange={(event) => setScenario(event.target.value)}
                >
                  <option value="">Normal answer</option>
                  {DEMO_ERRORS.map(({ code, label }) => (
                    <option key={code} value={code}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          )}
        </div>
      </header>

      <div
        className="fg-chat-viewport"
        ref={viewportRef}
        onScroll={handleScroll}
        tabIndex={0}
        aria-label="Conversation"
      >
        {turns.length === 0 ? (
          <AssistantEmptyState
            status={status}
            documentType={documentType}
            disabled={!canAsk}
            onSuggestion={send}
            onChooseDocument={onChooseDocument}
            onRetryDocument={onRetryDocument}
          />
        ) : (
          <div
            className="fg-chat-transcript"
            role="log"
            aria-label="Messages"
            aria-relevant="additions text"
          >
            {turns.map((turn) => (
              <AssistantTurn
                key={turn.id}
                turn={turn}
                document={activeDocument}
                retryDisabled={!canAsk}
                onRetry={(event) => retry(turn.id, event.detail === 0)}
              />
            ))}
          </div>
        )}
      </div>

      <footer className="fg-chat-footer">
        <div className="fg-chat-footer-inner">
          {!atLatest && turns.length > 0 && (
            <button
              type="button"
              className="fg-chat-jump"
              onClick={jumpToLatest}
            >
              <AssistantIcon name="down" size={16} /> Jump to latest
            </button>
          )}
          {seconds > 0 && (
            <p className="fg-chat-cooldown">
              <AssistantIcon name="info" size={16} />
              <span>
                <span role="status">Requests paused.</span> Try again in{" "}
                {seconds >= 60
                  ? `${Math.ceil(seconds / 60)} min`
                  : `${seconds}s`}
                .
              </span>
            </p>
          )}
          <form
            className="fg-chat-form"
            onSubmit={(event) => {
              event.preventDefault();
              send(draft);
            }}
          >
            <div className="fg-chat-compose">
              <label htmlFor="fg-chat-message" className="fg-chat-sr-only">
                Your question
              </label>
              <textarea
                id="fg-chat-message"
                ref={composerRef}
                rows={1}
                placeholder={
                  available
                    ? "Ask about your document…"
                    : "An active, processed document is required"
                }
                aria-describedby="fg-chat-context-note fg-chat-length"
                aria-invalid={length > MESSAGE_LIMIT || undefined}
                enterKeyHint="send"
                value={blocked ? "" : draft}
                disabled={!available}
                onChange={(event) => setDraft(event.target.value)}
                onKeyDown={handleComposerKey}
              />
              <button
                className="fg-chat-send"
                type="submit"
                disabled={!canAsk || !isValidQuestion(draft)}
                aria-label="Send question"
                title="Send question"
              >
                <AssistantIcon name="send" size={21} />
              </button>
            </div>
            <div className="fg-chat-compose-meta">
              <span>Enter to send · Shift+Enter for a new line</span>
              <span
                id="fg-chat-length"
                className={
                  length > MESSAGE_LIMIT ? "fg-chat-over-limit" : undefined
                }
              >
                {length.toLocaleString("en-IN")} / 2,000
              </span>
            </div>
          </form>
          <p id="fg-chat-context-note" className="fg-chat-note">
            <AssistantIcon name="info" size={14} />
            Questions are processed independently. Include the full context in
            each question.
          </p>
        </div>
      </footer>
    </section>
  );
}
