import Skeleton from "../components/ui/Skeleton.jsx";
import { useEffect, useState } from "react";
import { Link, Navigate, useParams } from "react-router-dom";
import { getSale } from "../services/api.js";
import "./transaction.css";

const money = (value) =>
  `PHP ${Number(value || 0).toLocaleString("en-PH", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

function formatDate(value) {
  if (!value) return "Date unavailable";
  const date = new Date(value);
  return `${date.toLocaleDateString("en-PH", {
    month: "short",
    day: "numeric",
    year: "numeric",
  })} | ${date.toLocaleTimeString("en-PH", {
    hour: "numeric",
    minute: "2-digit",
  })}`;
}

function paymentLabel(value) {
  if (!value) return "Not recorded";
  if (value.toLowerCase() === "gcash") return "GCash";
  return value.replace(/^./, (letter) => letter.toUpperCase());
}

function statusLabel(value) {
  if (!value) return "Unknown";
  return value.replace(/^./, (letter) => letter.toUpperCase());
}

function statusNote(status) {
  if (status === "pending")
    return "This sale is still pending. It is included in the recent list and excluded from completed sales totals.";
  if (status === "voided")
    return "This sale has been voided and is excluded from completed sales totals.";
  return "This sale has been recorded as completed.";
}

export default function Transaction() {
  const { saleId } = useParams();
  const [sale, setSale] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!saleId) return undefined;
    const controller = new AbortController();

    async function loadSale() {
      setLoading(true);
      setError("");
      try {
        const result = await getSale(saleId, controller.signal);
        if (!controller.signal.aborted) setSale(result);
      } catch (err) {
        if (!controller.signal.aborted)
          setError(err.message || "Unable to load this transaction.");
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }

    loadSale();
    return () => controller.abort();
  }, [saleId]);

  if (!saleId) return <Navigate to="/admin/sales" replace />;

  const items = sale?.items || [];
  const subtotal = items.reduce(
    (sum, item) => sum + Number(item.line_total || 0),
    0,
  );
  const total = Number(sale?.total || 0);
  const tax = 0;

  return (
    <div className="transaction-page">
      <Link className="transaction-back" to="/admin/sales">
        Back to sales
      </Link>
      {loading ? (
        <p className="transaction-message" role="status">
          <Skeleton variant="rows">Loading transaction...</Skeleton>
        </p>
      ) : error ? (
        <p className="transaction-error" role="alert">
          {error}
        </p>
      ) : sale ? (
        <>
          <header className="transaction-heading">
            <div className="transaction-title-row">
              <h1>{sale.reference}</h1>
              <span
                className={`transaction-status transaction-status-${sale.status || "unknown"}`}
              >
                {statusLabel(sale.status)}
              </span>
            </div>
            <p>
              {formatDate(sale.created_at)} |{" "}
              {paymentLabel(sale.payment_method)}
            </p>
          </header>

          <section
            className="transaction-overview"
            aria-label="Transaction overview"
          >
            <article className="transaction-card transaction-customer-card">
              <dl className="transaction-details">
                <div>
                  <dt>Customer</dt>
                  <dd>Walk-in</dd>
                </div>
                <div>
                  <dt>Customer type</dt>
                  <dd>Walk-in</dd>
                </div>
                <div>
                  <dt>Payment</dt>
                  <dd>{paymentLabel(sale.payment_method)}</dd>
                </div>
                <div>
                  <dt>Status</dt>
                  <dd>{statusLabel(sale.status)}</dd>
                </div>
              </dl>
            </article>

            <article className="transaction-card transaction-payment-card">
              <h2>Payment summary</h2>
              <dl className="transaction-totals">
                <div>
                  <dt>Subtotal</dt>
                  <dd>{money(subtotal)}</dd>
                </div>
                <div>
                  <dt>Tax</dt>
                  <dd>{money(tax)}</dd>
                </div>
                <div className="transaction-grand-total">
                  <dt>Total</dt>
                  <dd>{money(total)}</dd>
                </div>
              </dl>
            </article>
          </section>

          <section
            className="transaction-line-items"
            aria-labelledby="transaction-items-title"
          >
            <h2 id="transaction-items-title">Line items</h2>
            <div className="transaction-table-wrap">
              <table className="transaction-table">
                <thead>
                  <tr>
                    <th>Product</th>
                    <th>Category</th>
                    <th className="transaction-number">Qty</th>
                    <th className="transaction-number">Unit price</th>
                    <th className="transaction-number">Line total</th>
                  </tr>
                </thead>
                <tbody>
                  {items.length ? (
                    items.map((item) => (
                      <tr key={item.id}>
                        <td>{item.product?.name || "Product unavailable"}</td>
                        <td>{item.product?.category || "Uncategorized"}</td>
                        <td className="transaction-number">
                          {Number(item.quantity || 0).toLocaleString("en-PH")}
                        </td>
                        <td className="transaction-number">
                          {money(item.unit_price)}
                        </td>
                        <td className="transaction-number">
                          {money(item.line_total)}
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td className="transaction-empty" colSpan={5}>
                        No line items are available.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>

          <aside className="transaction-note">
            <p>{statusNote(sale.status)}</p>
          </aside>
        </>
      ) : null}
    </div>
  );
}
