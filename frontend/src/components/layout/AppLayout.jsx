import { useEffect, useRef, useState } from "react";
import { FinancialOutlet } from "./FinancialOutlet.jsx";
import { useLocation, useNavigate } from "react-router-dom";
import { useAppAuth } from "../../app/authAdapter.js";
import { useWorkspace } from "../../state/index.js";
import Sidebar from "./Sidebar.jsx";
import { WorkspaceSelector } from "./WorkspaceSelector.jsx";
import "./AppLayout.css";

const PAGE_INFO = {
  home: {
    title: "Upload Bank Statement",
    subtitle:
      "Upload your bank statement (CSV or XLSX) to parse records and generate financial insights",
  },
  documents: {
    title: "Documents",
    subtitle:
      "Browse your financial workspaces and inspect uploaded document metadata",
  },
  transactions: {
    title: "Transaction History & Ledger",
    subtitle:
      "High-density verifiable ledger with multi-parameter filtering and row provenance",
  },
  dashboard: {
    title: "Financial Dashboard",
    subtitle:
      "Visual overview of your financial health, cash flows, and performance",
  },
  summary: {
    title: "Financial Summary",
    subtitle: "Verified report and source evidence",
  },
  assistant: {
    title: "AI Financial Assistant",
    subtitle:
      "Conversational assistant with deterministic financial tools and number verification",
  },
  "chat-history": {
    title: "Audit & Chat History",
    subtitle:
      "Review historical questions, tool executions, and data provenance traces",
  },
  settings: {
    title: "Settings",
    subtitle:
      "Account preferences, format conventions, and workspace configuration",
  },
};

function resolvePageKey(pathname) {
  if (pathname.startsWith("/documents")) return "documents";
  if (pathname.startsWith("/settings")) return "settings";
  if (pathname.endsWith("/summary")) return "summary";
  if (pathname.startsWith("/dashboard") || pathname.endsWith("/dashboard")) {
    return "dashboard";
  }
  if (
    pathname.startsWith("/transactions") ||
    pathname.endsWith("/transactions")
  )
    return "transactions";
  if (pathname.startsWith("/assistant") || pathname.endsWith("/chat")) {
    return "assistant";
  }
  if (pathname.startsWith("/chat-history")) return "chat-history";
  return "home";
}

export default function AppLayout({ children }) {
  const { user, signOut } = useAppAuth();
  const { workspaceId } = useWorkspace();
  const [menuOpen, setMenuOpen] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();
  const mainRef = useRef(null);

  const pageInfo =
    PAGE_INFO[resolvePageKey(location.pathname)] || PAGE_INFO.home;

  useEffect(() => {
    setMenuOpen(false);
    mainRef.current?.focus();
  }, [location.pathname]);

  return (
    <div className="fg-app-layout">
      <a className="skip-link" href="#main">
        Skip to content
      </a>

      <Sidebar
        id="main-navigation"
        open={menuOpen}
        onNavigate={() => setMenuOpen(false)}
        user={user}
        workspaceId={workspaceId}
        onLogout={async () => {
          const result = await signOut();
          const logoutNotice =
            result?.remoteRevoked === false
              ? result.error ||
                "Remote session revocation could not be confirmed."
              : result?.localCleared === false
                ? "Local session clearance could not be confirmed."
                : null;
          navigate("/login", { replace: true, state: { logoutNotice } });
        }}
      />

      <div className="fg-main-area">
        <header className="fg-topbar">
          <div className="fg-topbar-page-info">
            <h1>{pageInfo.title}</h1>
            <p>{pageInfo.subtitle}</p>
          </div>

          <div className="fg-topbar-actions">
            <WorkspaceSelector />
            {user?.email && (
              <span className="fg-account-label">{user.email}</span>
            )}
            <button
              type="button"
              className="fg-menu-toggle"
              aria-expanded={menuOpen}
              aria-controls="main-navigation"
              onClick={() => setMenuOpen((open) => !open)}
            >
              Menu
            </button>
          </div>
        </header>

        <main id="main" tabIndex={-1} ref={mainRef} className="fg-page-content">
          <FinancialOutlet>{children}</FinancialOutlet>
        </main>
      </div>
    </div>
  );
}
