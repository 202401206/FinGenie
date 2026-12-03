import { usePreferences } from "../../hooks/usePreferences.js";
import React, {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { AssistantIcon } from "./AssistantIcon.jsx";
import { AssistantTurn } from "./AssistantTurn.jsx";
import { ConversationHistory } from "./ConversationHistory.jsx";
import { chatTitle, activeTurns } from "./conversation.js";
import {
  CALCULATIONS,
  DOCUMENT_LABELS,
  SUGGESTIONS,
  suggestedFollowUps,
} from "./catalog.js";
import {
  CHAT_DISCLAIMER,
  describeChatError,
  isValidQuestion,
  MESSAGE_LIMIT,
  messageLength,
  requestAssistantReply,
} from "./chatService.js";
import { DEMO_ERRORS, requestDemoReply } from "./demoChat.js";
import { requestChatV2 } from "../ai-v2/api.js";
import {
  demoChatPrompts,
  demoStreamOutcomes,
  requestDemoChatV2,
} from "../demo/demoChatV2.js";
import { demoPrompts } from "../demo/demoConversation.js";
import { CapabilityExplorer } from "./CapabilityExplorer.jsx";
import { capabilities, capabilityHelpQuery } from "./capabilities.js";
import "../ai-v2/financial.css";
import "./AssistantPage.css";

const starterTools = {
  bank_statement: [
    ["bank_monthly_cash_flow", "flow"],
    ["bank_spending_categories", "outflow"],
    ["bank_recurring_transactions", "retry"],
    ["bank_simulate_scenario", "wallet"],
  ],
  balance_sheet: [
    ["balance_sheet_verify_reconciliation", "check"],
    ["balance_sheet_working_capital", "wallet"],
    ["balance_sheet_current_ratio", "flow"],
  ],
};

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
  v2,
  demoSample,
  demo,
}) {
  let suggestions = [];
  if (!status) {
    if (demo) {
      suggestions = demoPrompts(documentType)
        .filter(
          ([title]) => demoSample !== "unreconciled" || title !== "Liquidity",
        )
        .map(([title, question], index) => ({
          title,
          question,
          icon: starterTools[documentType][index]?.[1] ?? "flow",
        }));
    } else if (v2) {
      suggestions = starterTools[documentType].map(([id, icon]) => {
        const { title, prompt } = capabilities.find((tool) => tool.id === id);
        return { title, question: prompt, icon };
      });
    } else {
      suggestions = SUGGESTIONS[documentType].map((id) => CALCULATIONS[id]);
    }
  }
  return (
    <div className="fg-chat-empty">
      <div className="fg-chat-hero-icon">
        <AssistantIcon name={status ? "document" : "sparkle"} size={31} />
      </div>
      <h2>
        {status?.title ??
          (documentType === "balance_sheet"
            ? "Explore the balance sheet"
            : "Explore your statement")}
      </h2>
      <p>
        {status?.message ??
          (documentType === "balance_sheet"
            ? "Check how it balances or ask how well current assets cover short-term obligations."
            : "Trace cash flow, investigate spending, or try a what-if question.")}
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
              Open Documents
              <AssistantIcon name="diagonal" size={16} />
            </button>
          )}
        </div>
      ) : (
        <div className="fg-chat-suggestions" aria-label="Suggested questions">
          {suggestions.map((item) => {
            return (
              <button
                className="fg-chat-suggestion"
                key={item.question}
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
  version = "1.0",
  workspaceId,
  document,
  documentType,
  loading,
  documentError,
  token,
  demo,
  demoSample,
  canInspectSource,
  onInspectSource,
  onChooseDocument,
  onRetryDocument,
  summaryQuestion,
  onSummaryQuestionUsed,
}) {
  const v2 = version === "2.0";
  const privacy = Boolean(usePreferences()?.interface?.privacy);
  const snapshot = useSyncExternalStore(
    conversation.subscribe,
    conversation.getSnapshot,
    conversation.getSnapshot,
  );
  const { chats, activeId, pendingChatId, blocked, retryAt } = snapshot;
  const turns = activeTurns(snapshot);
  const currentChat = chats.find((chat) => chat.id === activeId);
  const [draft, setDraft] = useState("");
  const [editing, setEditing] = useState(null);
  const [showHistory, setShowHistory] = useState(false);
  const [tools, setTools] = useState(null);
  const [scenario, setScenario] = useState("");
  const [atLatest, setAtLatest] = useState(true);
  const viewportRef = useRef(null);
  const transcriptRef = useRef(null);
  const composerRef = useRef(null);
  const historyToggleRef = useRef(null);
  const historyCloseRef = useRef(null);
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
  const historyOpen = available && showHistory && !privacy;
  const canAsk =
    !privacy && available && pendingChatId === null && seconds === 0;
  const latestAnswer = turns.findLast((turn) => turn.response);
  const showDisclaimer =
    v2 &&
    !privacy &&
    turns.some(({ response }) => response?.disclaimer === CHAT_DISCLAIMER);
  const followUps = v2
    ? [
        ...new Map(
          (turns.at(-1)?.status === "answered"
            ? turns.at(-1).response.suggestions
            : []
          )
            .filter(({ prompt }) => isValidQuestion(prompt))
            .map(({ label, prompt }) => [
              prompt,
              { title: label, question: prompt },
            ]),
        ).values(),
      ].slice(0, 3)
    : suggestedFollowUps(documentType, turns);
  const context = {
    workspaceId,
    documentId: activeDocument?.id,
    canInspectSource,
    onInspectSource,
    bank: documentType === "bank_statement",
    demo,
  };
  const validDraft =
    isValidQuestion(draft) && (!editing || draft !== editing.message);
  const length = messageLength(draft);
  const helpQuery = !editing && validDraft ? capabilityHelpQuery(draft) : null;

  useLayoutEffect(() => {
    if (!v2) return;
    return () => conversation.stop();
  }, [conversation, v2]);

  useLayoutEffect(() => {
    if (v2 && privacy) conversation.stop();
  }, [conversation, privacy, v2]);

  useEffect(() => {
    if (available) return;
    setDraft("");
    setEditing(null);
    setShowHistory(false);
    setScenario("");
  }, [available]);

  useEffect(() => {
    if (!summaryQuestion || !available || privacy) return;
    setDraft(summaryQuestion);
    setEditing(null);
    composerRef.current?.focus({ preventScroll: true });
    onSummaryQuestionUsed?.();
  }, [summaryQuestion, available, privacy, onSummaryQuestionUsed]);

  useLayoutEffect(() => {
    if (historyOpen) historyCloseRef.current?.focus();
  }, [historyOpen]);

  useLayoutEffect(() => {
    const composer = composerRef.current;
    composer.style.height = "0px";
    composer.style.height = `${Math.min(composer.scrollHeight, 144)}px`;
  }, [draft, privacy]);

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
    if (transcriptRef.current) observer.observe(transcriptRef.current);
    return () => observer.disconnect();
  }, [activeId, turns.length, privacy]);

  useLayoutEffect(() => {
    const viewport = viewportRef.current;
    if (followLatest.current) viewport.scrollTop = viewport.scrollHeight;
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

  function ask(message, signal, processing) {
    if (v2) {
      return demo
        ? requestDemoChatV2({
            sample: demoSample,
            message,
            signal,
            scenario,
            ...processing,
          })
        : requestChatV2({
            workspaceId,
            documentId: activeDocument?.id,
            token,
            message,
            signal,
            ...processing,
          });
    }
    return demo
      ? requestDemoReply({ type: documentType, message, signal, scenario })
      : requestAssistantReply({ workspaceId, token, message, signal });
  }

  function completeAction(accepted, focusComposer) {
    if (!accepted) return;
    setScenario("");
    if (focusComposer) composerRef.current.focus({ preventScroll: true });
  }

  function sendDraft() {
    if (!privacy && available && helpQuery !== null) {
      setTools({ query: helpQuery, returnToComposer: true });
      setDraft("");
      return;
    }
    if (!canAsk || !validDraft) return;
    const accepted = editing
      ? conversation.edit(editing.id, draft, ask)
      : conversation.send(draft, ask);
    if (!accepted) return;
    followLatest.current = true;
    setAtLatest(true);
    setDraft(editing?.previousDraft ?? "");
    setEditing(null);
    completeAction(true, true);
  }

  function sendSuggestion(message, focusComposer) {
    if (!canAsk || editing) return;
    if (v2) {
      setDraft(message);
      composerRef.current.focus({ preventScroll: true });
      return;
    }
    completeAction(conversation.send(message, ask), focusComposer);
  }

  function editQuestion(turn) {
    setEditing({
      id: turn.id,
      message: turn.message,
      previousDraft: editing?.previousDraft ?? draft,
    });
    setDraft(turn.message);
    composerRef.current.focus({ preventScroll: true });
  }

  function cancelEdit() {
    setDraft(editing.previousDraft);
    setEditing(null);
    composerRef.current.focus({ preventScroll: true });
  }

  function resetThread() {
    followLatest.current = true;
    setAtLatest(true);
    setDraft("");
    setEditing(null);
  }

  function newChat() {
    conversation.newChat();
    resetThread();
    composerRef.current.focus({ preventScroll: true });
  }

  function selectChat(id) {
    if (conversation.switchChat(id)) resetThread();
  }

  function deleteChat(id) {
    if (conversation.deleteChat(id) && id === activeId) resetThread();
  }

  function closeHistory() {
    setShowHistory(false);
    historyToggleRef.current?.focus({ preventScroll: true });
  }

  function handleComposerKey(event) {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Escape" && editing) {
      event.preventDefault();
      cancelEdit();
      return;
    }
    if (event.key !== "Enter" || event.shiftKey) return;
    event.preventDefault();
    if (!event.repeat) sendDraft();
  }

  return (
    <section
      className={v2 ? "fg-chat fg-chat--v2" : "fg-chat"}
      aria-labelledby="fg-chat-title"
    >
      {!privacy && (
        <ConversationHistory
          open={historyOpen}
          closeRef={historyCloseRef}
          chats={chats}
          activeId={activeId}
          pendingChatId={pendingChatId}
          onClose={closeHistory}
          onNew={newChat}
          onSelect={selectChat}
          onRename={conversation.renameChat}
          onDelete={deleteChat}
        />
      )}
      <div className="fg-chat-main">
        <header className="fg-chat-header">
          <div className="fg-chat-header-inner">
            <div className="fg-chat-header-top">
              <span className="fg-chat-brand">
                <AssistantIcon name="sparkle" />
              </span>
              <div className="fg-chat-heading">
                <h1 id="fg-chat-title">AI Financial Assistant</h1>
                {currentChat && !privacy && (
                  <p title={chatTitle(currentChat)}>{chatTitle(currentChat)}</p>
                )}
              </div>
              <div className="fg-chat-header-actions">
                {available && !privacy && (
                  <>
                    <button
                      ref={historyToggleRef}
                      className="fg-chat-quiet fg-chat-icon-button"
                      type="button"
                      onClick={
                        historyOpen ? closeHistory : () => setShowHistory(true)
                      }
                      aria-expanded={historyOpen}
                      aria-controls="fg-chat-history"
                      aria-label={
                        historyOpen
                          ? "Collapse chat history"
                          : "Open chat history"
                      }
                      title="Chat history"
                    >
                      <AssistantIcon name="history" size={19} />
                    </button>
                    {!historyOpen && (
                      <button
                        className="fg-chat-quiet fg-chat-start"
                        type="button"
                        onClick={newChat}
                        aria-label="New chat"
                        title="New chat"
                      >
                        <AssistantIcon name="plus" size={19} />
                        <span>New chat</span>
                      </button>
                    )}
                  </>
                )}
              </div>
            </div>
            <div className="fg-chat-context">
              <div className="fg-chat-context-file">
                <AssistantIcon name="document" size={19} />
                <div className="fg-chat-context-name">
                  <strong
                    title={
                      privacy ? undefined : activeDocument?.original_filename
                    }
                  >
                    {privacy
                      ? "Document hidden"
                      : (activeDocument?.original_filename ??
                        (loading ? "Loading document…" : "No active document"))}
                  </strong>
                  {activeDocument && (
                    <span>
                      {[
                        "Active document",
                        DOCUMENT_LABELS[documentType],
                        activeDocument.currency,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  )}
                </div>
              </div>
              {activeDocument && onChooseDocument && (
                <button
                  type="button"
                  className="fg-chat-quiet fg-chat-change"
                  onClick={onChooseDocument}
                >
                  Change<span className="fg-chat-change-long"> document</span>
                </button>
              )}
            </div>
            {demo && !privacy && (
              <details className="fg-chat-demo-settings">
                <summary>
                  Demo developer controls{" "}
                  <AssistantIcon name="chevron" size={14} />
                </summary>
                <div className="fg-chat-demo-controls">
                  {v2 &&
                    (scenario === "replay" || scenario === "slow") &&
                    demoSample !== "partial" &&
                    documentType === "bank_statement" && (
                      <label>
                        Sample question
                        <select
                          value=""
                          disabled={!canAsk || Boolean(editing)}
                          onChange={(event) =>
                            sendSuggestion(event.target.value, true)
                          }
                        >
                          <option value="" disabled>
                            Choose a recorded question
                          </option>
                          {demoChatPrompts.map(([label, prompt]) => (
                            <option key={prompt} value={prompt}>
                              {label}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                  <label>
                    Next demo response
                    <select
                      value={scenario}
                      onChange={(event) => setScenario(event.target.value)}
                    >
                      <option value="">Normal answer</option>
                      {(v2 ? demoStreamOutcomes : DEMO_ERRORS).map(
                        ({ code, label }) => (
                          <option key={code} value={code}>
                            {label}
                          </option>
                        ),
                      )}
                    </select>
                  </label>
                </div>
              </details>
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
          {privacy ? (
            <div className="fg-chat-empty">
              <h2>Conversation hidden</h2>
              <p>
                Turn off Privacy mode to read messages and continue the
                conversation.
              </p>
            </div>
          ) : turns.length === 0 || !available ? (
            <AssistantEmptyState
              status={status}
              v2={v2}
              demo={demo && v2}
              demoSample={demoSample}
              documentType={documentType}
              disabled={!canAsk}
              onSuggestion={sendSuggestion}
              onChooseDocument={onChooseDocument}
              onRetryDocument={onRetryDocument}
            />
          ) : (
            <div
              className="fg-chat-transcript"
              ref={transcriptRef}
              role="log"
              aria-label={
                currentChat
                  ? `Messages in ${chatTitle(currentChat)}`
                  : "Messages"
              }
              aria-relevant="additions text"
            >
              {turns.map((turn) => (
                <AssistantTurn
                  key={turn.id}
                  turn={turn}
                  document={activeDocument}
                  context={context}
                  editing={editing?.id === turn.id}
                  editDisabled={!canAsk}
                  onEdit={() => editQuestion(turn)}
                  retryDisabled={!canAsk}
                  onRetry={(event) => {
                    if (canAsk)
                      completeAction(
                        conversation.retry(turn.id, ask),
                        event.detail === 0,
                      );
                  }}
                  onRegenerate={
                    latestAnswer?.id === turn.id && turn.status === "answered"
                      ? (event) => {
                          if (canAsk)
                            completeAction(
                              conversation.regenerate(ask),
                              event.detail === 0,
                            );
                        }
                      : undefined
                  }
                />
              ))}
              {available && followUps.length > 0 && (
                <section
                  className="fg-chat-followups"
                  aria-label="Suggested follow-up questions"
                >
                  <h2>Explore next</h2>
                  <div>
                    {followUps.map(({ title, question }) => (
                      <button
                        key={question}
                        type="button"
                        className="fg-chat-quiet fg-chat-followup"
                        title={question}
                        aria-label={question}
                        disabled={!canAsk || Boolean(editing)}
                        onClick={(event) =>
                          sendSuggestion(question, event.detail === 0)
                        }
                      >
                        {title}
                        <AssistantIcon name="diagonal" size={14} />
                      </button>
                    ))}
                  </div>
                </section>
              )}
            </div>
          )}
        </div>

        <footer className="fg-chat-footer">
          <div className="fg-chat-footer-inner">
            {!privacy && !atLatest && turns.length > 0 && (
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
            {pendingChatId !== null && pendingChatId !== activeId && (
              <p className="fg-chat-note" role="status">
                FinGenie is answering a question in another chat.
              </p>
            )}
            <form
              className="fg-chat-form"
              onSubmit={(event) => {
                event.preventDefault();
                sendDraft();
              }}
            >
              {editing && !privacy && (
                <div className="fg-chat-editing">
                  <span>
                    <AssistantIcon name="edit" size={14} />{" "}
                    {v2 && editing.id !== turns.at(-1)?.id
                      ? "Editing starts a revised chat"
                      : "Editing a question"}
                  </span>
                  <button
                    type="button"
                    className="fg-chat-quiet"
                    onClick={cancelEdit}
                  >
                    Cancel edit
                  </button>
                </div>
              )}
              <div className="fg-chat-compose">
                <label htmlFor="fg-chat-message" className="fg-chat-sr-only">
                  {editing ? "Edit question" : "Your question"}
                </label>
                <textarea
                  id="fg-chat-message"
                  ref={composerRef}
                  rows={1}
                  placeholder={
                    privacy
                      ? "Privacy mode is on"
                      : available
                        ? "Ask about this document…"
                        : "An active, processed document is required"
                  }
                  aria-describedby="fg-chat-context-note fg-chat-length"
                  aria-invalid={
                    (!privacy && length > MESSAGE_LIMIT) || undefined
                  }
                  enterKeyHint="send"
                  value={available && !privacy ? draft : ""}
                  disabled={!available || privacy}
                  onChange={(event) => setDraft(event.target.value)}
                  onKeyDown={handleComposerKey}
                />
                <div className="fg-chat-compose-actions">
                  <button
                    type="button"
                    className="fg-chat-quiet fg-chat-tools"
                    aria-haspopup="dialog"
                    aria-expanded={tools !== null}
                    aria-controls={
                      tools !== null ? "fg-assistant-tools" : undefined
                    }
                    onClick={() =>
                      setTools({ query: "", returnToComposer: false })
                    }
                  >
                    <AssistantIcon name="sources" size={16} /> Tools
                  </button>
                  {v2 && pendingChatId !== null && !privacy ? (
                    <button
                      type="button"
                      className="fg-chat-send fg-chat-stop"
                      aria-label="Stop generation"
                      title="Stop generation"
                      onClick={() => {
                        conversation.stop();
                        composerRef.current?.focus({ preventScroll: true });
                      }}
                    >
                      <span className="fg-chat-stop-icon" aria-hidden="true" />{" "}
                      Stop
                    </button>
                  ) : (
                    <button
                      className="fg-chat-send"
                      type="submit"
                      disabled={
                        (!canAsk || !validDraft) &&
                        (helpQuery === null || privacy || !available)
                      }
                      aria-label={
                        editing ? "Resend edited question" : "Send question"
                      }
                      title={
                        editing ? "Resend edited question" : "Send question"
                      }
                    >
                      <AssistantIcon name="send" size={21} />
                    </button>
                  )}
                </div>
              </div>
              <div className="fg-chat-compose-meta">
                <span>
                  Enter to send · Shift+Enter for a new line · /tools to browse
                </span>
                <span
                  id="fg-chat-length"
                  className={
                    length > MESSAGE_LIMIT ? "fg-chat-over-limit" : undefined
                  }
                >
                  {(privacy ? 0 : length).toLocaleString("en-IN")} / 2,000
                </span>
              </div>
            </form>
            {showDisclaimer && (
              <p className="fg-chat-disclaimer fg-chat-shared-disclaimer">
                {CHAT_DISCLAIMER}
              </p>
            )}
            <p
              id="fg-chat-context-note"
              className={v2 ? "fg-chat-sr-only" : "fg-chat-note"}
            >
              <AssistantIcon name="info" size={14} />
              {v2
                ? "FinGenie uses recent completed exchanges from this chat."
                : "Questions are processed independently. Include the full context in each question."}
            </p>
          </div>
        </footer>
      </div>
      {tools !== null && (
        <CapabilityExplorer
          query={tools.query}
          documentType={documentType}
          version={version}
          demo={demo}
          demoSample={demoSample}
          canPrefill={available && !privacy}
          onClose={() => {
            setTools(null);
            if (tools.returnToComposer)
              requestAnimationFrame(() =>
                composerRef.current?.focus({ preventScroll: true }),
              );
          }}
          onPrompt={(question) => {
            setDraft(question);
            setEditing(null);
            setTools(null);
            requestAnimationFrame(() =>
              composerRef.current?.focus({ preventScroll: true }),
            );
          }}
        />
      )}
    </section>
  );
}
