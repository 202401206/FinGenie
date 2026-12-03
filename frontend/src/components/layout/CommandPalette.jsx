import { useId, useLayoutEffect, useRef, useState } from "react";
import { Modal } from "./Modal.jsx";

export function CommandPalette({
  mode,
  items,
  status,
  onDismiss,
  onBrowseDocuments,
}) {
  const [query, setQuery] = useState("");
  const [position, setPosition] = useState(0);
  const inputRef = useRef(null);
  const listRef = useRef(null);
  const listId = useId();
  const open = Boolean(mode);
  const workspace = mode === "workspace";
  const words = query.toLocaleLowerCase().trim().split(/\s+/);
  const matches = items.filter(({ title, keywords = "" }) => {
    const searchable = `${title} ${keywords}`.toLocaleLowerCase();
    return words.every((word) => searchable.includes(word));
  });
  const selected = Math.min(position, matches.length - 1);
  const label = workspace ? "Switch workspace" : "Command palette";

  useLayoutEffect(() => {
    setQuery("");
    setPosition(0);
  }, [mode]);

  useLayoutEffect(() => {
    if (open)
      listRef.current?.children[selected]?.scrollIntoView?.({
        block: "nearest",
      });
  }, [open, selected, query]);

  function handleKey(event) {
    if (event.nativeEvent.isComposing || matches.length === 0) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const delta = event.key === "ArrowDown" ? 1 : -1;
      setPosition((selected + delta + matches.length) % matches.length);
    } else if (event.key === "Enter") {
      event.preventDefault();
      matches[selected]?.run();
    }
  }

  return (
    <Modal
      open={open}
      initialFocus={inputRef}
      label={label}
      className="fg-command"
      onDismiss={onDismiss}
    >
      {workspace && <h2 className="fg-command-title">Switch workspace</h2>}
      <div className="fg-command-header">
        <input
          ref={inputRef}
          role="combobox"
          aria-label={workspace ? "Search workspaces" : "Search commands"}
          aria-expanded={open}
          aria-autocomplete="list"
          aria-controls={listId}
          aria-activedescendant={
            open && selected >= 0 ? `${listId}-${selected}` : undefined
          }
          placeholder={
            workspace ? "Find a workspace…" : "Search pages and actions…"
          }
          onChange={(event) => {
            setQuery(event.target.value);
            setPosition(0);
          }}
          onKeyDown={handleKey}
          value={query}
        />
        <button
          type="button"
          className="fg-icon-button"
          aria-label="Close search"
          onClick={onDismiss}
        >
          ×
        </button>
      </div>
      {status && (
        <p className="fg-command-status" role="status">
          {status}
        </p>
      )}
      {!status && matches.length === 0 && (
        <p className="fg-command-status" role="status">
          {query ? "No matching results." : "Nothing to show."}
        </p>
      )}
      <ul
        className="fg-command-results"
        role="listbox"
        aria-label={label}
        id={listId}
        ref={listRef}
      >
        {matches.map(({ id, title, detail, run, current }, index) => (
          <li
            id={`${listId}-${index}`}
            key={id}
            role="option"
            aria-selected={selected === index}
            aria-current={current ? "true" : undefined}
            onMouseDown={(event) => event.preventDefault()}
            onClick={run}
          >
            <span>{title}</span>
            {detail && (
              <small>
                {current ? `${detail} · Current workspace` : detail}
              </small>
            )}
          </li>
        ))}
      </ul>
      <div className="fg-command-footer">
        <p className="fg-command-hint">
          <kbd>↑</kbd> <kbd>↓</kbd> Move <kbd>Enter</kbd> Select <kbd>Esc</kbd>{" "}
          Close
        </p>
        {workspace && (
          <button
            type="button"
            className="fg-utility-button"
            onClick={onBrowseDocuments}
          >
            Browse Documents
          </button>
        )}
      </div>
    </Modal>
  );
}
