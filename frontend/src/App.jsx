import { Navigate, Route, Routes } from "react-router-dom";
import { useAuth } from "./hooks/useAuth.js";
import { AppProviders } from "./state/AppProviders.jsx";
import UploadPage from "./features/upload/UploadPage.jsx";
import SettingsPage from "./features/settings/SettingsPage.jsx";
import DocumentsPage from "./features/documents/DocumentsPage.jsx";
import DocumentDetail from "./features/documents/DocumentDetail.jsx";
import AppLayout from "./components/layout/AppLayout.jsx";

function PlaceholderPage({ title, description }) {
  return (
    <section
      className="fg-placeholder-page"
      style={{ padding: "64px 24px", textAlign: "center" }}
    >
      <span
        style={{
          display: "inline-block",
          fontSize: "11px",
          fontWeight: 700,
          color: "#1D8A60",
          background: "#E7F3EB",
          padding: "4px 10px",
          borderRadius: "20px",
          marginBottom: "12px",
          letterSpacing: "0.8px",
        }}
      >
        SPRINT 2 ROADMAP
      </span>
      <h2
        style={{
          fontSize: "22px",
          fontWeight: 700,
          margin: "8px 0",
          color: "#18352F",
        }}
      >
        {title}
      </h2>
      <p
        style={{
          color: "#66776D",
          fontSize: "14px",
          maxWidth: "480px",
          margin: "0 auto 16px auto",
          lineHeight: 1.5,
        }}
      >
        {description}
      </p>
      <div style={{ fontSize: "12px", color: "#88998E" }}>
        This module is scheduled for Sprint 2 per team specification.
      </div>
    </section>
  );
}

function AppShell() {
  const { user } = useAuth();
  return (
    <AppProviders key={user?.id ?? "signed-out"}>
      <AppLayout />
    </AppProviders>
  );
}

function App() {
  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route index element={<Navigate to="/upload" replace />} />
        <Route path="/upload" element={<UploadPage />} />
        <Route path="/documents" element={<DocumentsPage />} />
        <Route path="/documents/:workspaceId" element={<DocumentDetail />} />
        <Route path="/settings" element={<SettingsPage />} />
        <Route
          path="/dashboard"
          element={
            <PlaceholderPage
              title="Financial Dashboard"
              description="Your financial summaries, charts and insights will appear here."
            />
          }
        />
        <Route
          path="/workspaces/:workspaceId/dashboard"
          element={
            <PlaceholderPage
              title="Financial Dashboard"
              description="Your financial summaries, charts and insights will appear here."
            />
          }
        />
        <Route
          path="/transactions"
          element={
            <PlaceholderPage
              title="Transactions"
              description="Your uploaded bank transactions will be displayed here."
            />
          }
        />
        <Route
          path="/assistant"
          element={
            <PlaceholderPage
              title="AI Assistant"
              description="Ask questions and get insights about your finances here."
            />
          }
        />
        <Route
          path="/workspaces/:workspaceId/chat"
          element={
            <PlaceholderPage
              title="AI Assistant"
              description="Ask questions and get insights about your finances here."
            />
          }
        />
        <Route
          path="/chat-history"
          element={
            <PlaceholderPage
              title="Chat History"
              description="Your previous AI conversations will appear here."
            />
          }
        />
        <Route path="*" element={<Navigate to="/upload" replace />} />
      </Route>
    </Routes>
  );
}

export { App };
export default App;
