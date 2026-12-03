import { FinancialProvider } from "./FinancialProvider.jsx";
import { useFinancialData } from "./contexts.js";
import { WorkspaceProvider } from "./WorkspaceProvider.jsx";
import { PreferencesProvider } from "./PreferencesProvider.jsx";
import { WorkspaceExperienceProvider } from "./WorkspaceExperienceProvider.jsx";
function FinancialScope({ children }) {
  const { financialEpoch } = useFinancialData();
  return (
    <WorkspaceProvider key={financialEpoch}>
      <WorkspaceExperienceProvider>{children}</WorkspaceExperienceProvider>
    </WorkspaceProvider>
  );
}
export function AppProviders({ children }) {
  return (
    <FinancialProvider>
      <PreferencesProvider>
        <FinancialScope>{children}</FinancialScope>
      </PreferencesProvider>
    </FinancialProvider>
  );
}
