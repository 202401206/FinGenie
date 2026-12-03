import { Link } from "react-router-dom";
import React, { useState } from "react";
import { createPortal } from "react-dom";
import "./Sidebar.css";

const NAV_GROUPS = [
  {
    label: "Workspace",
    items: [
      {
        id: "home",
        label: "Documents",
        icon: "documents",
      },
      {
        id: "upload",
        label: "Upload",
        icon: "documents",
      },
      {
        id: "dashboard",
        label: "Dashboard",
        icon: "dashboard",
      },
      {
        id: "transactions",
        label: "Transactions",
        icon: "transactions",
      },
    ],
  },
  {
    label: "Intelligence",
    items: [
      {
        id: "summary",
        label: "AI Summary",
        name: "AI Summary",
        icon: "summary",
      },
      {
        id: "assistant",
        label: "AI Assistant",
        icon: "assistant",
      },
    ],
  },
  {
    items: [{ id: "settings", label: "Settings", icon: "settings" }],
  },
];

function NavIcon({ name }) {
  const common = {
    width: 20,
    height: 20,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.8,
    strokeLinecap: "round",
    strokeLinejoin: "round",
    "aria-hidden": true,
  };

  switch (name) {
    case "documents":
      return (
        <svg {...common}>
          <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z" />
          <path d="M7 12h10" />
        </svg>
      );
    case "logout":
      return (
        <svg {...common}>
          <path d="M10 5H6a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h4m5-12 5 5-5 5m-6-5h11" />
        </svg>
      );
    case "transactions":
      return (
        <svg {...common}>
          <path d="M7 7h13l-3-3" />
          <path d="m20 7-3 3" />
          <path d="M17 17H4l3 3" />
          <path d="m4 17 3-3" />
        </svg>
      );
    case "dashboard":
      return (
        <svg {...common}>
          <rect x="3" y="3" width="7" height="7" rx="1.5" />
          <rect x="14" y="3" width="7" height="7" rx="1.5" />
          <rect x="3" y="14" width="7" height="7" rx="1.5" />
          <rect x="14" y="14" width="7" height="7" rx="1.5" />
        </svg>
      );
    case "summary":
      return (
        <svg {...common}>
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z" />
          <path d="M14 2v6h6M8 13h8M8 17h5" />
        </svg>
      );
    case "assistant":
      return (
        <svg {...common}>
          <path d="m12 3 1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3Z" />
          <path d="m19 15 .9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9L19 15Z" />
          <path d="m5 16 .7 1.3L7 18l-1.3.7L5 20l-.7-1.3L3 18l1.3-.7L5 16Z" />
        </svg>
      );
    case "settings":
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="3" />
          <path d="m19.4 15 .1.1 1.4 1.1-1.4 2.4-1.7-.7a8 8 0 0 1-1.7 1l-.3 1.8h-2.8l-.3-1.8a8 8 0 0 1-1.7-1l-1.7.7-1.4-2.4 1.4-1.1a7 7 0 0 1 0-2l-1.4-1.1 1.4-2.4 1.7.7a8 8 0 0 1 1.7-1l.3-1.8h2.8l.3 1.8a8 8 0 0 1 1.7 1l1.7-.7 1.4 2.4-1.4 1.1a7 7 0 0 1 0 2Z" />
        </svg>
      );
    default:
      return null;
  }
}

export function Sidebar({
  demo = false,
  pathFor,
  activePage,
  activeTab,
  onNavigate,
  user,
  onLogout,
  onExitDemo,
  onDismiss,
  onToggle,
  collapsed,
}) {
  const [tooltip, setTooltip] = useState(null);
  function showTooltip(event, label) {
    if (!collapsed) return;
    const rect = event.currentTarget.getBoundingClientRect();
    setTooltip({
      label,
      top: rect.top + rect.height / 2,
      left: rect.right + 14,
    });
  }

  const page = activePage || activeTab || "home";
  const currentTab = page;
  const action = demo ? onExitDemo : onLogout;
  const actionLabel = demo ? "Exit demo" : "Sign out";
  const identity = demo
    ? "Synthetic workspace"
    : user?.email || "FinGenie account";

  return (
    <aside className="fg-sidebar" onScroll={() => setTooltip(null)}>
      <div className="fg-sidebar-brand">
        <span className="fg-sidebar-logo" aria-hidden="true">
          F
        </span>
        <span className="fg-sidebar-wordmark">FinGenie</span>
        {onToggle && (
          <button
            type="button"
            className="fg-sidebar-toggle"
            onClick={onToggle}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            aria-expanded={!collapsed}
            title={
              collapsed
                ? "Expand sidebar (Alt+Shift+B)"
                : "Collapse sidebar (Alt+Shift+B)"
            }
          >
            <svg
              viewBox="0 0 24 24"
              width="18"
              height="18"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.7"
              aria-hidden="true"
            >
              <rect x="3.5" y="5" width="17" height="14" rx="2" />
              <path d="M9 5v14" />
            </svg>
          </button>
        )}
        {onDismiss && (
          <button
            type="button"
            autoFocus
            className="fg-sidebar-close"
            aria-label="Close navigation"
            onClick={onDismiss}
          >
            ×
          </button>
        )}
      </div>

      <nav
        className="fg-sidebar-nav"
        aria-label="Main navigation"
        onScroll={() => setTooltip(null)}
      >
        {NAV_GROUPS.map(({ label, items }) => (
          <div
            key={label ?? items[0].id}
            className="fg-nav-group"
            role={label ? "group" : undefined}
            aria-label={label}
          >
            {label && (
              <span className="fg-nav-heading" aria-hidden="true">
                {label}
              </span>
            )}
            {items
              .filter((item) => !demo || item.id !== "upload")
              .map((item) => {
                const isActive = currentTab === item.id;
                const Item = pathFor ? Link : "button";
                return (
                  <Item
                    key={item.id}
                    {...(pathFor
                      ? { to: pathFor(item.id) }
                      : { type: "button" })}
                    className="fg-nav-item"
                    onClick={pathFor ? onDismiss : () => onNavigate(item.id)}
                    aria-label={item.label}
                    title={collapsed ? undefined : item.label}
                    onFocus={(event) => showTooltip(event, item.label)}
                    onBlur={() => setTooltip(null)}
                    onMouseEnter={(event) => showTooltip(event, item.label)}
                    onMouseLeave={() => setTooltip(null)}
                    onKeyDown={(event) => {
                      if (event.key === "Escape") setTooltip(null);
                    }}
                    aria-current={isActive ? "page" : undefined}
                  >
                    <NavIcon name={item.icon} />
                    <span className="fg-nav-label">{item.label}</span>
                  </Item>
                );
              })}
          </div>
        ))}
      </nav>

      <div className="fg-sidebar-footer">
        <div className="fg-sidebar-identity">
          <span className="fg-account-avatar" aria-hidden="true">
            {demo ? "D" : user?.email?.charAt(0).toUpperCase() || "F"}
          </span>
          <div className="fg-account-details">
            <span>{demo ? "Demo mode" : "Signed in"}</span>
            <strong title={identity}>{identity}</strong>
          </div>
        </div>
        {action && (
          <button
            type="button"
            onClick={action}
            aria-label={actionLabel}
            title={collapsed ? undefined : actionLabel}
            className="fg-sidebar-logout"
            onFocus={(event) => showTooltip(event, actionLabel)}
            onBlur={() => setTooltip(null)}
            onMouseEnter={(event) => showTooltip(event, actionLabel)}
            onMouseLeave={() => setTooltip(null)}
            onKeyDown={(event) => {
              if (event.key === "Escape") setTooltip(null);
            }}
          >
            <NavIcon name="logout" />
            <span>{actionLabel}</span>
          </button>
        )}
      </div>
      {collapsed &&
        tooltip &&
        createPortal(
          <span
            className="fg-sidebar-tooltip"
            aria-hidden="true"
            style={{ top: tooltip.top, left: tooltip.left }}
          >
            {tooltip.label}
          </span>,
          document.body,
        )}
    </aside>
  );
}

export default Sidebar;
