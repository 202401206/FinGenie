import { Navigate, Route, Routes } from "react-router-dom";
import UploadPage from "./features/upload/UploadPage.jsx";
import SettingsPage from "./features/settings/SettingsPage.jsx";
import AppLayout from "./components/layout/AppLayout.jsx";

function PlaceholderPage({ title, description }) {
  return (
    <section className="fg-placeholder-page">
      <span className="fg-step-label">COMING SOON</span>
      <h2>{title}</h2>
      <p>{description}</p>
      <p className="fg-placeholder-note">
        This section will be connected when its development is completed.
      </p>
    </section>
  );
}

function App() {
  return (
    <Routes>
      <Route element={<AppLayout />}>
        <Route index element={<Navigate to="/upload" replace />} />
        <Route path="/upload" element={<UploadPage />} />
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

// Support both named and default imports.
export { App };
export default App;
