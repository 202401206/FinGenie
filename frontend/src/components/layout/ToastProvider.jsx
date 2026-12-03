import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { ToastContext } from "../../hooks/useToast.js";

function Toast({ item, dismiss }) {
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  useEffect(() => {
    if (hovered || focused) return;
    const timeout = setTimeout(() => dismiss(item.id), 6500);
    return () => clearTimeout(timeout);
  }, [hovered, focused, item.id, dismiss]);

  return (
    <div
      className={`fg-toast fg-toast--${item.tone}`}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={(event) =>
        setFocused(event.currentTarget.contains(event.relatedTarget))
      }
    >
      <span>{item.message}</span>
      <button
        type="button"
        onClick={() => dismiss(item.id)}
        aria-label="Dismiss notification"
      >
        ×
      </button>
    </div>
  );
}

export function ToastProvider({ scope, children }) {
  const [items, setItems] = useState([]);
  const nextId = useRef(0);
  const activeScope = useRef(scope);

  useLayoutEffect(() => {
    activeScope.current = scope;
    setItems([]);
    return () => {
      activeScope.current = null;
    };
  }, [scope]);

  const dismiss = useCallback((id) => {
    setItems((current) => current.filter((item) => item.id !== id));
  }, []);

  const notify = useCallback(
    (message, tone = "success") => {
      if (activeScope.current !== scope) return;
      const id = ++nextId.current;
      setItems((current) => [
        ...current.filter((item) => item.message !== message).slice(-2),
        { id, scope, message, tone },
      ]);
    },
    [scope],
  );

  function messageList(tone) {
    return items
      .filter((item) => item.scope === scope && item.tone === tone)
      .map((item) => <Toast key={item.id} item={item} dismiss={dismiss} />);
  }

  return (
    <ToastContext.Provider value={notify}>
      {children}
      <div className="fg-toast-stack">
        <div aria-live="polite" aria-relevant="additions">
          {messageList("success")}
        </div>
        <div aria-live="assertive" aria-relevant="additions">
          {messageList("error")}
        </div>
      </div>
    </ToastContext.Provider>
  );
}
