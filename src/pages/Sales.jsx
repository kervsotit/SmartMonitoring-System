import Skeleton from "../components/ui/Skeleton.jsx";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { getSales } from "../services/api.js";
import "./sales.css";

const categories = [
  "All categories",
  "Beverages",
  "Coffee",
  "Tea",
  "Snacks",
  "Instant Food",
  "Household",
  "Personal Care",
];
const money = (value) =>
  `PHP ${Number(value || 0).toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

function formatDate(value) {
  if (!value) return "N/A";
  const date = new Date(value);
  return `${date.toLocaleDateString("en-PH", { month: "short", day: "numeric", year: "numeric" })}, ${date.toLocaleTimeString("en-PH", { hour: "numeric", minute: "2-digit" })}`;
}

function productSummary(items = []) {
  const names = items.map((item) => item.product?.name).filter(Boolean);
  if (!names.length)
    return `${items.length} ${items.length === 1 ? "item" : "items"}`;
  return names.length > 1 ? `${names[0]} +${names.length - 1} more` : names[0];
}

function statusLabel(status) {
  if (status === "voided") return "Voided";
  return status ? status[0].toUpperCase() + status.slice(1) : "Unknown";
}

export default function Sales() {
  const [search, setSearch] = useState("");
  const [searchInput, setSearchInput] = useState("");
  const [category, setCategory] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [page, setPage] = useState(1);
  const [sort, setSort] = useState("created_at");
  const [direction, setDirection] = useState("desc");
  const [result, setResult] = useState({
    data: [],
    total: 0,
    last_page: 1,
    from: 0,
    to: 0,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(searchInput);
      setPage(1);
    }, 250);
    return () => clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    const controller = new AbortController();
    async function loadSales() {
      setLoading(true);
      setError("");
      try {
        const response = await getSales(
          { search, category, from, to, page, sort, direction },
          controller.signal,
        );
        if (!controller.signal.aborted) setResult(response);
      } catch (err) {
        if (!controller.signal.aborted) setError(err.message);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    loadSales();
    return () => controller.abort();
  }, [search, category, from, to, page, sort, direction]);

  function updateFilter(setter, value) {
    setter(value);
    setPage(1);
  }

  function updateDateFilter(setter, value) {
    setter(value);
    setSort("created_at");
    setDirection("asc");
    setPage(1);
  }

  function changeSort(field) {
    if (sort === field) {
      setDirection((current) => current === "asc" ? "desc" : "asc");
    } else {
      setSort(field);
      setDirection(field === "created_at" ? "desc" : "asc");
    }
    setPage(1);
  }

  function sortableHeading(label, field, className = "") {
    const active = sort === field;
    return (
      <th className={className} aria-sort={active ? (direction === "asc" ? "ascending" : "descending") : "none"}>
        <button
          className="sales-sort-button"
          type="button"
          onClick={() => changeSort(field)}
          aria-label={`${label}, sort ${active ? (direction === "asc" ? "descending" : "ascending") : field === "created_at" ? "newest first" : "ascending"}`}
        >
          {label}<span aria-hidden="true">{active ? (direction === "asc" ? " ↑" : " ↓") : " ↕"}</span>
        </button>
      </th>
    );
  }

  return (
    <section className="sales-page">
      <header className="sales-heading">
        <div>
          <h1>Sales</h1>
          <p>
            Review completed and voided transactions. Search by transaction or
            product, then filter by category and date.
          </p>
        </div>
      </header>

      <form
        className="sales-filters"
        onSubmit={(event) => event.preventDefault()}
      >
        <label className="sales-search-field">
          <span>Search</span>
          <input
            value={searchInput}
            onChange={(event) => setSearchInput(event.target.value)}
            placeholder="Transaction or product"
            aria-label="Search transaction or product"
          />
        </label>
        <label>
          <span>Category</span>
          <select
            value={category}
            onChange={(event) => updateFilter(setCategory, event.target.value)}
            aria-label="Filter by category"
          >
            {categories.map((item) => (
              <option key={item} value={item === "All categories" ? "" : item}>
                {item}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>From</span>
          <input
            type="date"
            value={from}
            max={to || undefined}
            onChange={(event) => updateDateFilter(setFrom, event.target.value)}
            aria-label="From date"
          />
        </label>
        <label>
          <span>To</span>
          <input
            type="date"
            value={to}
            min={from || undefined}
            onChange={(event) => updateDateFilter(setTo, event.target.value)}
            aria-label="To date"
          />
        </label>
        <button
          className="sales-reset"
          type="button"
          onClick={() => {
            setSearch("");
            setCategory("");
            setFrom("");
            setTo("");
            setSort("created_at");
            setDirection("desc");
            setPage(1);
          }}
        >
          Clear filters
        </button>
      </form>

      <div className="sales-summary" aria-live="polite">
        {loading
          ? "Loading transactions…"
          : result.total
            ? `Showing ${result.from}-${result.to} of ${result.total} transactions`
            : "No transactions match these filters"}
      </div>

      {error && (
        <div className="sales-error" role="alert">
          {error}
        </div>
      )}

      <div className="sales-table-wrap">
        <table className="sales-table">
          <thead>
            <tr>
              {sortableHeading("Transaction", "reference")}
              {sortableHeading("Date", "created_at")}
              <th>Product</th>
              <th>Payment</th>
              {sortableHeading("Total", "total", "sales-number")}
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td className="sales-empty" colSpan={6}>
                  <Skeleton variant="rows">Loading transactions…</Skeleton>
                </td>
              </tr>
            ) : result.data.length === 0 ? (
              <tr>
                <td className="sales-empty" colSpan={6}>
                  No sales found for the selected filters.
                </td>
              </tr>
            ) : (
              result.data.map((sale) => (
                <tr key={sale.id}>
                  <td className="sales-reference">
                    <Link
                      className="sales-reference-link"
                      to={`/admin/transaction/${sale.id}`}
                    >
                      {sale.reference}
                    </Link>
                  </td>
                  <td>{formatDate(sale.created_at)}</td>
                  <td>{productSummary(sale.items || [])}</td>
                  <td>
                    {sale.payment_method === "gcash"
                      ? "GCash"
                      : (sale.payment_method || "Cash").replace(
                          /^./,
                          (letter) => letter.toUpperCase(),
                        )}
                  </td>
                  <td className="sales-number">{money(sale.total)}</td>
                  <td>
                    <span
                      className={`sales-status sales-status-${sale.status}`}
                    >
                      {statusLabel(sale.status)}
                    </span>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <footer className="sales-pagination">
        <span>
          Page {page} of {result.last_page || 1}
        </span>
        <div>
          <button
            type="button"
            disabled={page <= 1 || loading}
            onClick={() => setPage((value) => value - 1)}
          >
            Previous
          </button>
          <button
            type="button"
            disabled={page >= (result.last_page || 1) || loading}
            onClick={() => setPage((value) => value + 1)}
          >
            Next
          </button>
        </div>
      </footer>
    </section>
  );
}
