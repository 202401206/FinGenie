import React, { useState } from "react";
import { AssistantIcon } from "./AssistantIcon.jsx";
import { CALCULATIONS } from "./catalog.js";

function inlineText(text) {
  return text.split(/(\*\*[^*\n]+\*\*|`[^`\n]+`)/g).map((part, index) => {
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return <strong key={index}>{part.slice(2, -2)}</strong>;
    }
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
      return <code key={index}>{part.slice(1, -1)}</code>;
    }
    return part;
  });
}

// Render the provider's basic text formatting using escaped React text nodes.
function AnswerText({ text }) {
  const blocks = [];
  for (const line of text.split(/\r?\n/)) {
    const content = line.trim();
    if (!content) {
      if (blocks.at(-1)?.kind !== "space")
        blocks.push({ kind: "space", lines: [] });
      continue;
    }

    const heading = content.match(/^#{1,6}\s+(.+)$/);
    const bullet = content.match(/^[-*•]\s+(.+)$/);
    const kind = heading ? "heading" : bullet ? "list" : "paragraph";
    const value = heading?.[1] ?? bullet?.[1] ?? content;
    const last = blocks.at(-1);
    if (kind !== "heading" && last?.kind === kind) last.lines.push(value);
    else blocks.push({ kind, lines: [value] });
  }

  return (
    <div className="fg-chat-answer-text">
      {blocks.map(({ kind, lines }, index) => {
        if (kind === "heading")
          return <h3 key={index}>{inlineText(lines[0])}</h3>;
        if (kind === "list") {
          return (
            <ul key={index}>
              {lines.map((line, item) => (
                <li key={item}>{inlineText(line)}</li>
              ))}
            </ul>
          );
        }
        if (kind === "paragraph")
          return <p key={index}>{inlineText(lines.join("\n"))}</p>;
        return null;
      })}
    </div>
  );
}

function SourceReferences({ sourceRefs, document }) {
  return (
    <details className="fg-chat-details">
      <summary>
        <AssistantIcon name="sources" size={16} />
        Source references
        <AssistantIcon name="chevron" size={14} />
      </summary>
      <ul className="fg-chat-evidence">
        {sourceRefs.map((source, index) => (
          <li key={index}>
            <strong>
              {source.document_id === document?.id
                ? document.original_filename
                : source.document_id}
            </strong>
            {source.sheet_name && <p>Sheet {source.sheet_name}</p>}
            {source.source_rows.length > 0 && (
              <p>
                {source.source_rows.length === 1 ? "Row" : "Rows"}{" "}
                {source.source_rows.join(", ")}
              </p>
            )}
            {source.field_paths.length > 0 && (
              <p className="fg-chat-fields">
                Fields <code>{source.field_paths.join(", ")}</code>
              </p>
            )}
          </li>
        ))}
      </ul>
    </details>
  );
}

function CalculationMethods({ calculationIds }) {
  return (
    <details className="fg-chat-details">
      <summary>
        <AssistantIcon name="formula" size={16} />
        Calculation methodology
        <AssistantIcon name="chevron" size={14} />
      </summary>
      <ul className="fg-chat-evidence">
        {[...new Set(calculationIds)].map((id) => {
          const calculation = Object.hasOwn(CALCULATIONS, id)
            ? CALCULATIONS[id]
            : null;
          return (
            <li key={id}>
              <strong>{calculation?.title ?? "Calculation"}</strong>
              {calculation && <p>{calculation.method}</p>}
              <code>{id}</code>
            </li>
          );
        })}
      </ul>
    </details>
  );
}

function Answer({ response, document }) {
  const [copyStatus, setCopyStatus] = useState("");

  async function copyResponse() {
    try {
      await navigator.clipboard.writeText(
        [response.text, response.disclaimer].filter(Boolean).join("\n\n"),
      );
      setCopyStatus("Copied");
    } catch {
      setCopyStatus("Copy unavailable. Select the response text to copy it.");
    }
  }

  return (
    <>
      <AnswerText text={response.text} />
      {response.disclaimer && (
        <p className="fg-chat-disclaimer">{response.disclaimer}</p>
      )}
      {(response.source_refs.length > 0 ||
        response.calculation_ids.length > 0) && (
        <div className="fg-chat-provenance">
          {response.source_refs.length > 0 && (
            <SourceReferences
              sourceRefs={response.source_refs}
              document={document}
            />
          )}
          {response.calculation_ids.length > 0 && (
            <CalculationMethods calculationIds={response.calculation_ids} />
          )}
        </div>
      )}
      <div className="fg-chat-copy">
        <button type="button" className="fg-chat-quiet" onClick={copyResponse}>
          <AssistantIcon
            name={copyStatus === "Copied" ? "check" : "copy"}
            size={15}
          />
          Copy response
        </button>
        <span role="status">{copyStatus}</span>
      </div>
    </>
  );
}

export function AssistantTurn({ turn, document, retryDisabled, onRetry }) {
  return (
    <article className="fg-chat-turn">
      <div className="fg-chat-user-message">
        <div className="fg-chat-message-label">You</div>
        <p>{turn.message}</p>
      </div>
      <div className="fg-chat-assistant-message">
        <span className="fg-chat-avatar">
          <AssistantIcon name="sparkle" size={19} />
        </span>
        <div className="fg-chat-reply">
          <div className="fg-chat-message-label">FinGenie</div>
          {turn.status === "pending" && (
            <div className="fg-chat-pending" role="status">
              <span className="fg-chat-dots" aria-hidden="true">
                <i />
                <i />
                <i />
              </span>
              Preparing your answer…
            </div>
          )}
          {turn.status === "failed" && (
            <div className="fg-chat-error">
              <p role="status">{turn.failure.message}</p>
              {turn.failure.retryable && (
                <button
                  type="button"
                  className="fg-chat-quiet"
                  disabled={retryDisabled}
                  onClick={onRetry}
                >
                  <AssistantIcon name="retry" size={16} />
                  Retry question
                </button>
              )}
            </div>
          )}
          {turn.status === "answered" && (
            <Answer response={turn.response} document={document} />
          )}
        </div>
      </div>
    </article>
  );
}
