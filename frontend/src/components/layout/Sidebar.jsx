import { NavLink } from "react-router-dom";
import "./Sidebar.css";

const NAV_ITEMS = [
  { id: "home", to: "/upload", label: "Home", icon: "home" },
  { id: "documents", to: "/documents", label: "Documents", icon: "documents" },
  {
    id: "dashboard",
    to: "/dashboard",
    label: "Financial Dashboard",
    icon: "dashboard",
  },
  {
    id: "transactions",
    to: "/transactions",
    label: "Transactions",
    icon: "transactions",
  },
  {
    id: "assistant",
    to: "/assistant",
    label: "AI Assistant",
    icon: "assistant",
  },
  {
    id: "summary",
    to: "/summary",
    label: "Financial Summary",
    icon: "documents",
  },
  {
    id: "chat-history",
    to: "/chat-history",
    label: "Session Chats",
    icon: "history",
  },
  { id: "settings", to: "/settings", label: "Settings", icon: "settings" },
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
    case "home":
      return (
        <svg {...common}>
          <path d="m3 10 9-7 9 7" />
          <path d="M5 9v11h14V9" />
          <path d="M9 20v-7h6v7" />
        </svg>
      );
    case "documents":
      return (
        <svg {...common}>
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z" />
          <path d="M14 2v6h6" />
          <path d="M8 13h8" />
          <path d="M8 17h6" />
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
    case "assistant":
      return (
        <svg {...common}>
          <path d="m12 3 1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3Z" />
          <path d="m19 15 .9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9L19 15Z" />
          <path d="m5 16 .7 1.3L7 18l-1.3.7L5 20l-.7-1.3L3 18l1.3-.7L5 16Z" />
        </svg>
      );
    case "history":
      return (
        <svg {...common}>
          <path d="M3 12a9 9 0 1 0 2.6-6.4L3 8" />
          <path d="M3 3v5h5" />
          <path d="M12 7v5l3 2" />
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

export default function Sidebar({
  id = "main-navigation",
  open = false,
  onNavigate,
  user,
  onLogout,
  workspaceId,
}) {
  const routeFor = (item) => {
    if (workspaceId && item.id === "dashboard")
      return `/workspaces/${encodeURIComponent(workspaceId)}/dashboard`;
    if (workspaceId && item.id === "assistant")
      return `/workspaces/${encodeURIComponent(workspaceId)}/chat`;
    if (workspaceId && ["summary", "transactions"].includes(item.id))
      return `/workspaces/${encodeURIComponent(workspaceId)}/${item.id}`;
    return item.to;
  };
  const accountName =
    user?.user_metadata?.full_name || user?.email || "FinGenie Account";
  const accountInitial = accountName.charAt(0).toUpperCase() || "F";

  return (
    <aside className={`fg-sidebar ${open ? "open" : ""}`}>
      <NavLink
        to="/upload"
        className="fg-sidebar-brand"
        onClick={() => onNavigate?.()}
      >
        <div className="fg-sidebar-logo">F</div>
        <span>FinGenie</span>
      </NavLink>

      <nav
        id={id}
        className={`fg-sidebar-nav ${open ? "open" : ""}`}
        aria-label="Main navigation"
      >
        {NAV_ITEMS.map((item) => (
          <NavLink
            key={item.id}
            to={routeFor(item)}
            state={workspaceId ? { workspaceId } : undefined}
            className={({ isActive }) =>
              `fg-nav-item ${isActive ? "active" : ""}`
            }
            onClick={() => onNavigate?.(item.id)}
          >
            <NavIcon name={item.icon} />
            <span>{item.label}</span>
          </NavLink>
        ))}
      </nav>

      <div className="fg-sidebar-footer">
        <div className="fg-account-avatar">{accountInitial}</div>

        <div className="fg-account-details">
          <strong>{accountName}</strong>
          <span>Financial workspace</span>
        </div>

        {onLogout && (
          <button
            type="button"
            onClick={onLogout}
            title="Sign out of FinGenie"
            style={{
              background: "none",
              border: "none",
              color: "var(--fg-soft-red, #dc2626)",
              cursor: "pointer",
              fontSize: "12px",
              fontWeight: 600,
              padding: "6px 8px",
              borderRadius: "6px",
            }}
          >
            Logout
          </button>
        )}
      </div>
    </aside>
  );
}
