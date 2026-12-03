import { useAmountDisplay } from "../../hooks/useAmountDisplay.js";
import React from "react";
import { Modal } from "../../components/layout/Modal.jsx";
import { formatDate } from "../../utils/formatters.js";
import "./Transactions.css";

export function TransactionDetailDrawer({ transaction, isOpen, onClose }) {
  const {
    privacy,
    currency: showCurrency,
    balance: showBalance,
  } = useAmountDisplay();
  if (!isOpen || !transaction) return null;

  const isCredit = transaction.type === "credit";

  return (
    <Modal
      className="fg-record-drawer"
      labelledBy="fg-record-title"
      onDismiss={onClose}
    >
      <header>
        <h2 id="fg-record-title">Transaction detail</h2>
        <button
          type="button"
          autoFocus
          onClick={onClose}
          aria-label="Close transaction detail"
        >
          ×
        </button>
      </header>

      <div className={`fg-record-amount ${isCredit ? "credit" : "debit"}`}>
        <span>{isCredit ? "Credit / Inflow" : "Debit / Outflow"}</span>
        <strong>
          {!privacy && (isCredit ? "+" : "-")}
          {showCurrency(transaction.amount, transaction.currency)}
        </strong>
        <time>{formatDate(transaction.date)}</time>
      </div>

      <section
        className="fg-record-narration"
        aria-labelledby="fg-record-narration"
      >
        <h3 id="fg-record-narration">Raw narration</h3>
        <p>
          {privacy
            ? "Narration hidden in Privacy mode"
            : String(transaction.description || "")}
        </p>
      </section>

      <dl className="fg-record-source">
        <div>
          <dt>Source file</dt>
          <dd>{privacy ? "Hidden" : String(transaction.source_file || "")}</dd>
        </div>
        <div>
          <dt>Source row</dt>
          <dd>Row #{transaction.source_row}</dd>
        </div>
        <div>
          <dt>Closing balance</dt>
          <dd>{showBalance(transaction.balance, transaction.currency)}</dd>
        </div>
      </dl>
    </Modal>
  );
}

export default TransactionDetailDrawer;
