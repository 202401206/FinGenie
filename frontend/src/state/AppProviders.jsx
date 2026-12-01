import { useCallback, useState } from "react";
import { FinancialContext } from "./contexts.js";
import { PreferencesProvider } from "./PreferencesProvider.jsx";
import { WorkspaceProvider } from "./WorkspaceProvider.jsx";

export function AppProviders({ children }) {
  const [financialEpoch, setEpoch] = useState(0);
  const invalidateFinancialData = useCallback(
    () => setEpoch((epoch) => epoch + 1),
    [],
  );

  return (
    <FinancialContext.Provider
      value={{
        financialEpoch,
        deletionPending: false,
        invalidateFinancialData,
      }}
    >
      <PreferencesProvider>
        <WorkspaceProvider key={financialEpoch}>{children}</WorkspaceProvider>
      </PreferencesProvider>
    </FinancialContext.Provider>
  );
}
