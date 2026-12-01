import { AuthEntry, Protected } from "./app/AuthBoundary.jsx";
import { OwnerPage } from "./app/routeRegistry.jsx";
import { Notice } from "./components/ui/Notice.jsx";
import { Navigate, Route, Routes } from "react-router-dom";
import { useAppAuth } from "./app/authAdapter.js";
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
  const { user } = useAppAuth();
  return (
    <Protected>
      <AppProviders key={user?.id ?? "signed-out"}>
        <AppLayout />
      </AppProviders>
    </Protected>
  );
}

function App() {
  return (
    <Routes>
      <Route path="/login" element={<AuthEntry />} />
      <Route path="/signup" element={<AuthEntry signup />} />
      <Route
        path="/auth/callback"
        element={<OwnerPage feature="auth" name="AuthCallbackPage" />}
      />
      <Route
        path="/forgot-password"
        element={<OwnerPage feature="auth" name="ForgotPasswordPage" />}
      />
      <Route
        path="/reset-password"
        element={<OwnerPage feature="auth" name="ResetPasswordPage" />}
      />
      <Route
        path="/demo-unavailable"
        element={
          <Notice
            title="Demo unavailable"
            error="Sign in with a real account to open your private workspace."
          />
        }
      />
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
          element={<OwnerPage feature="dashboard" name="DashboardPage" />}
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
          element={<OwnerPage feature="assistant" name="ChatPage" />}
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
