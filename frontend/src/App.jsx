import { WorkspaceFeature } from "./app/WorkspaceFeature.jsx";
import SettingsPage from "./features/settings/SettingsPage.jsx";
import UploadPage from "./features/upload/UploadPage.jsx";
import DocumentsPage from "./features/documents/DocumentsPage.jsx";
import DocumentDetail from "./features/documents/DocumentDetail.jsx";
import {
  BrowserRouter,
  Link,
  Navigate,
  Route,
  Routes,
  useInRouterContext,
  useLocation,
} from "react-router-dom";
import { AuthEntry, Protected } from "./app/AuthBoundary.jsx";
import { useAppAuth } from "./app/authAdapter.js";
import { OwnerPage } from "./app/routeRegistry.jsx";
import { useWorkspace } from "./state/index.js";
import { AppProviders } from "./state/AppProviders.jsx";
import AppLayout from "./components/layout/AppLayout.jsx";
import { Notice } from "./components/ui/Notice.jsx";
import DemoPage from "./features/demo/DemoPage.jsx";
function SelectedWorkspace({ view }) {
  const workspace = useWorkspace();
  const location = useLocation();
  const workspaceId =
    workspace.workspaceId ??
    (typeof location.state?.workspaceId === "string"
      ? location.state.workspaceId
      : null);
  return workspaceId ? (
    <Navigate
      to={`/workspaces/${encodeURIComponent(workspaceId)}/${view}`}
      replace
    />
  ) : (
    <Notice title="Choose a workspace">
      <Link to="/documents">Open documents to select a workspace</Link>
    </Notice>
  );
}
function PrivateApp() {
  const { user } = useAppAuth();
  return (
    <Protected>
      <AppProviders key={user?.id ?? "signed-out"}>
        <AppLayout />
      </AppProviders>
    </Protected>
  );
}
function AppRoutes() {
  return (
    <Routes>
      <Route path="/login" element={<AuthEntry />} />
      <Route path="/signup" element={<AuthEntry signup />} />
      <Route
        path="/forgot-password"
        element={<OwnerPage feature="auth" name="ForgotPasswordPage" />}
      />
      <Route
        path="/reset-password"
        element={<OwnerPage feature="auth" name="ResetPasswordPage" />}
      />
      <Route
        path="/auth/callback"
        element={<OwnerPage feature="auth" name="AuthCallbackPage" />}
      />
      <Route path="/demo" element={<DemoPage />} />
      <Route
        path="/demo-unavailable"
        element={<Navigate to="/demo" replace />}
      />
      <Route element={<PrivateApp />}>
        <Route index element={<Navigate to="/documents" replace />} />
        <Route path="/documents" element={<DocumentsPage />} />
        <Route path="/upload" element={<UploadPage />} />
        <Route path="/settings" element={<SettingsPage />} />
        <Route
          path="/dashboard"
          element={<SelectedWorkspace view="dashboard" />}
        />
        <Route
          path="/transactions"
          element={<SelectedWorkspace view="transactions" />}
        />
        <Route path="/summary" element={<SelectedWorkspace view="summary" />} />
        <Route path="/assistant" element={<SelectedWorkspace view="chat" />} />
        <Route
          path="/chat-history"
          element={<SelectedWorkspace view="chat" />}
        />
        <Route path="/documents/:workspaceId" element={<DocumentDetail />} />
        <Route
          path="/workspaces/:workspaceId/dashboard"
          element={
            <WorkspaceFeature feature="dashboard" name="DashboardPage" />
          }
        />
        <Route
          path="/workspaces/:workspaceId/chat"
          element={<WorkspaceFeature feature="assistant" name="ChatPage" />}
        />
        <Route
          path="/workspaces/:workspaceId/summary"
          element={<WorkspaceFeature feature="summary" name="SummaryPage" />}
        />
        <Route
          path="/workspaces/:workspaceId/transactions"
          element={
            <WorkspaceFeature feature="transactions" name="TransactionsPage" />
          }
        />
        <Route
          path="*"
          element={
            <Notice title="Page not found">
              <Link to="/documents">Open documents</Link>
            </Notice>
          }
        />
      </Route>
    </Routes>
  );
}
export function App() {
  const hasRouter = useInRouterContext();
  return hasRouter ? (
    <AppRoutes />
  ) : (
    <BrowserRouter>
      <AppRoutes />
    </BrowserRouter>
  );
}
export default App;
