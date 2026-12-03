import React from "react";
import { Modal } from "../../components/layout/Modal.jsx";
import {
  formatCurrency,
  formatBalance,
  formatDate,
} from "../../utils/formatters.js";
import "./Transactions.css";

export function TransactionDetailDrawer({ transaction, isOpen, onClose }) {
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
          {isCredit ? "+" : "-"}
          {formatCurrency(transaction.amount, transaction.currency)}
        </strong>
        <time>{formatDate(transaction.date)}</time>
      </div>

      <section
        className="fg-record-narration"
        aria-labelledby="fg-record-narration"
      >
        <h3 id="fg-record-narration">Raw narration</h3>
        <p>{String(transaction.description || "")}</p>
      </section>

      <dl className="fg-record-source">
        <div>
          <dt>Source file</dt>
          <dd>{String(transaction.source_file || "")}</dd>
        </div>
        <div>
          <dt>Source row</dt>
          <dd>Row #{transaction.source_row}</dd>
        </div>
        <div>
          <dt>Closing balance</dt>
          <dd>{formatBalance(transaction.balance, transaction.currency)}</dd>
        </div>
      </dl>
    </Modal>
  );
}

export default TransactionDetailDrawer;
