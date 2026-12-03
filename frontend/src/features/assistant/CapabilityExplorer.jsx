import { useRef, useState } from "react";
import { Modal } from "../../components/layout/Modal.jsx";
import { capabilities, capabilityAvailability } from "./capabilities.js";
import "./CapabilityExplorer.css";

const toolScope = (tool) =>
  tool.document === "bank_statement"
    ? "Bank statements"
    : tool.document === "balance_sheet"
      ? "Balance sheets"
      : "Both document types";

export function CapabilityExplorer({
  query,
  documentType,
  version,
  demo,
  demoSample,
  canPrefill,
  onPrompt,
  onClose,
}) {
  const [search, setSearch] = useState(query);
  const [currentOnly, setCurrentOnly] = useState(false);
  const searchRef = useRef(null);
  const terms = search.toLowerCase().trim().split(/\s+/).filter(Boolean);
  const results = capabilities
    .map((tool) => ({
      tool,
      availability: capabilityAvailability(tool, {
        documentType,
        version,
        demo,
        demoSample,
      }),
    }))
    .filter(({ tool, availability }) => {
      const text = [
        tool.title,
        tool.detail,
        tool.prompt,
        tool.keywords,
        tool.id.replaceAll("_", " "),
        availability.label,
        toolScope(tool),
      ]
        .join(" ")
        .toLowerCase();
      return (
        (!currentOnly || availability.available) &&
        terms.every((term) => text.includes(term))
      );
    });
  return (
    <Modal
      id="fg-assistant-tools"
      className="fg-capability-modal"
      labelledBy="fg-capability-title"
      initialFocus={searchRef}
      onDismiss={onClose}
    >
      <header className="fg-capability-header">
        <h2 id="fg-capability-title">Assistant tools</h2>
        <button
          type="button"
          className="fg-icon-button"
          aria-label="Close Assistant tools"
          onClick={onClose}
        >
          ×
        </button>
      </header>
      <p>
        Explore {capabilities.length} tools. Choosing an example fills your
        question without sending it.
      </p>
      <div className="fg-capability-filters">
        <label>
          Search tools
          <input
            type="search"
            ref={searchRef}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Cash flow, recurring payments, ratios…"
          />
        </label>
        {documentType && (
          <label className="fg-capability-scope">
            <input
              type="checkbox"
              checked={currentOnly}
              onChange={(event) => setCurrentOnly(event.target.checked)}
            />{" "}
            Tools for this document
          </label>
        )}
      </div>
      <p className="fg-capability-count" role="status">
        {results.length} tools found
      </p>
      {results.length === 0 ? (
        <p>Try a different search or show tools for all documents.</p>
      ) : (
        <ul className="fg-capability-list">
          {results.map(({ tool, availability }) => (
            <li key={tool.id}>
              <div className="fg-capability-item-heading">
                <h3>{tool.title}</h3>
                <span>
                  {toolScope(tool)} · {availability.label}
                </span>
              </div>
              <p>{tool.detail}</p>
              {(availability.reason ||
                tool.requirement ||
                (version === "2.0" && tool.v2Note)) && (
                <p className="fg-capability-notes">
                  {availability.reason ??
                    [tool.requirement, version === "2.0" && tool.v2Note]
                      .filter(Boolean)
                      .join(" ")}
                </p>
              )}
              {availability.available && canPrefill ? (
                <button
                  type="button"
                  className="fg-v2-text-button"
                  onClick={() => onPrompt(tool.prompt)}
                >
                  {tool.prompt}
                </button>
              ) : (
                <p className="fg-capability-example">{tool.prompt}</p>
              )}
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}
