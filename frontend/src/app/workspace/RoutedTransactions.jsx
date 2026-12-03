import { useState } from "react";
import { TransactionHistoryPage } from "../../features/transactions/TransactionHistoryPage.jsx";
import { TransactionDetailDrawer } from "../../features/transactions/TransactionDetailDrawer.jsx";
import { useWorkspaceExperience } from "../../state/WorkspaceExperienceContext.js";

export default function RoutedTransactions() {
  const x = useWorkspaceExperience();
  const [selected, setSelected] = useState(null);
  if (x.owned.workspace?.document_type === "balance_sheet")
    return <p>Balance sheets do not have a bank transaction ledger.</p>;
  return (
    <>
      <TransactionHistoryPage
        transactions={x.transactions}
        total={x.total}
        offset={x.offset}
        limit={50}
        documentMetadata={x.metadata}
        loading={x.transactionLoading}
        error={x.transactionError?.message}
        onPageChange={x.setOffset}
        onRetry={x.refreshTransactions}
        onSelectTransaction={setSelected}
        onNavigateUpload={() => x.onNavigate("upload")}
      />
      <TransactionDetailDrawer
        transaction={selected}
        isOpen={Boolean(selected)}
        onClose={() => setSelected(null)}
      />
    </>
  );
}
