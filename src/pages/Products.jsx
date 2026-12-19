import Skeleton from "../components/ui/Skeleton.jsx";
import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { createProduct, getProducts } from "../services/api";
import Pagination from "../components/ui/Pagination.jsx";
import "./Products.css";

function getStatus(item) {
  if (!item.is_active) return "Inactive";
  if (item.stock_quantity === 0) return "Out of stock";
  if (item.stock_quantity <= item.reorder_level) return "Low stock";
  return "In stock";
}

function formatPrice(price) {
  return `PHP ${Number(price).toLocaleString("en-PH", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function stockDuration(days) {
  if (days == null) return "—";
  if (days < 1) return "Under 1 day";
  return `${days.toLocaleString("en-PH")} ${days === 1 ? "day" : "days"}`;
}

function StockPlan({ item }) {
  const plan = item.inventory;
  const estimated = plan?.suggested_units != null;

  return (
    <tr>
      <td>
        <strong>{item.name}</strong>
        <small>{item.sku}</small>
      </td>
      <td data-label="On hand">{item.stock_quantity}<small>{getStatus(item)}</small></td>
      <td data-label="Reorder level">{item.reorder_level}</td>
      <td data-label="Units per day">
        {estimated ? plan.daily_units.toLocaleString("en-PH") : "—"}
        {plan && <small>{plan.units_sold} sold in {plan.history_days} days</small>}
      </td>
      <td data-label="Est. time left">
        {item.stock_quantity === 0 ? "Out of stock" : stockDuration(plan?.days_left)}
      </td>
      <td data-label="Suggested order">
        {!estimated ? "Not enough history" : plan.suggested_units > 0 ? (
          <strong className="stock-suggestion">
            {plan.suggested_units.toLocaleString("en-PH")} {plan.suggested_units === 1 ? "unit" : "units"}
          </strong>
        ) : "Covered"}
        {plan?.suggested_units > 0 && (
          <small><Link to="/admin/purchasing?view=new" state={{ product: item, quantity: plan.suggested_units }}>Start draft</Link></small>
        )}
      </td>
    </tr>
  );
}

export default function Products() {
  const [params, setParams] = useSearchParams();
  const planning = params.get("view") === "stock";
  const requestedStock = params.get("stock");
  const stock = ["in", "low", "out", "reorder"].includes(requestedStock) ? requestedStock : "";
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [items, setItems] = useState([]);
  const [filters, setFilters] = useState({
    page: 1, limit: 10, search: "", category: "",
    sort: planning ? "stock_quantity" : "name", direction: "asc",
  });
  const [searchInput, setSearchInput] = useState("");
  const [pagination, setPagination] = useState(null);
  const [summary, setSummary] = useState({ total: 0, low_stock: 0, in_stock: 0, out_of_stock: 0 });
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");
  const [form, setForm] = useState({
    name: "",
    category: "",
    price: "",
    stock_quantity: "",
  });

  useEffect(() => {
    const timer = setTimeout(() => {
      const normalizedSearch = searchInput.trim();
      setFilters((current) => current.search === normalizedSearch
        ? current
        : { ...current, search: normalizedSearch, page: 1 });
    }, 250);
    return () => clearTimeout(timer);
  }, [searchInput]);

  async function handleAddProduct(event) {
    event.preventDefault();
    setSaving(true);
    setFormError("");
    try {
      const skuBase =
        form.name
          .trim()
          .toUpperCase()
          .replace(/[^A-Z0-9]+/g, "-")
          .replace(/^-|-$/g, "")
          .slice(0, 38) || "ITEM";
      await createProduct({
        sku: `${skuBase}-${Date.now().toString(36).toUpperCase()}`,
        name: form.name.trim(),
        category: form.category.trim() || null,
        price: Number(form.price),
        stock_quantity: Number(form.stock_quantity),
      });
      setLoading(true);
      setFilters((current) => ({ ...current, page: 1 }));
      setRevision((current) => current + 1);
      setForm({ name: "", category: "", price: "", stock_quantity: "" });
      setIsAddOpen(false);
    } catch (err) {
      setFormError(err.message || "Unable to save product.");
    } finally {
      setSaving(false);
    }
  }

  useEffect(() => {
    const controller = new AbortController();

    async function loadProducts() {
      setLoading(true);
      setError("");

      try {
        const result = await getProducts({
          ...filters,
          stock,
          ...(planning && { include_inventory: true, include_metrics: false, is_active: true }),
        }, controller.signal);
        if (controller.signal.aborted) return;

        setItems(result.data);
        setPagination(result.pagination);
        setSummary(result.summary);
      } catch (err) {
        if (controller.signal.aborted) return;

        setItems([]);
        setPagination(null);
        setSummary({ total: 0, low_stock: 0, in_stock: 0, out_of_stock: 0 });
        setError(err.message);
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    }

    loadProducts();
    return () => {
      controller.abort();
    };
  }, [filters, revision, planning, stock]);

  function changeView(showPlan, stockFilter) {
    setLoading(true);
    setFilters((current) => ({ ...current, page: 1 }));
    setParams({
      ...(showPlan && { view: "stock" }),
      ...(stockFilter && { stock: stockFilter }),
    }, { replace: true });
  }

  function updateFilter(key, value) {
    setLoading(true);
    setFilters((current) => ({ ...current, [key]: value, page: 1 }));
  }

  return (
    <div className={planning ? "product stock-planning" : "product"}>
      <div className="product_header">
        <button
          className="product-add-button"
          onClick={() => {
            setFormError("");
            setIsAddOpen(true);
          }}
        >
          Add product
        </button>
        <Link className="product-cashier-link" to="/admin/cashier">
          Open cashier
        </Link>
        <div className="product_header-title">
          <h1>Products</h1>
          <p>{planning ? "Stock coverage and suggested order quantities." : "Catalog, stock, and year-to-date sales."}</p>
        </div>
      </div>

      {error && <p role="alert">{error}</p>}

      {planning && stock === "reorder" && (
        <button type="button" className="inventory-clear" onClick={() => changeView(true, "")}>
          Low or out of stock only &middot; Show all
        </button>
      )}
      <div className="inventory-switch" role="group" aria-label="Product view">
        <button type="button" aria-pressed={!planning} onClick={() => planning && changeView(false, stock)}>
          Catalog
        </button>
        <button type="button" aria-pressed={planning} onClick={() => !planning && changeView(true, stock)}>
          Stock planning
        </button>
      </div>
      {planning && (
        <div className="inventory-guide">
          <h2>14-day restock plan</h2>
          <details>
            <summary>How estimates work</summary>
            <p>Suggested units cover 14 days of average demand after subtracting stock on hand. Estimates use up to 30 full UTC days of completed sales, excluding today and the day each product was added.</p>
            <p>Active products need at least 7 full days of history and sales on 2 different days. Stockouts can make demand look lower. Check pending deliveries before ordering.</p>
          </details>
          <button type="button" className="inventory-filters-toggle" aria-expanded={filtersOpen} aria-controls="catalog-filters" onClick={() => setFiltersOpen(!filtersOpen)}>
            {filtersOpen ? "Hide filters" : "Show filters"}
          </button>
        </div>
      )}

      <div id="catalog-filters" className={filtersOpen ? "catalog-filters is-open" : "catalog-filters"}>
        <label>
          Search products
          <input value={searchInput} maxLength={120}
            onChange={(event) => setSearchInput(event.target.value)} />
        </label>
        <label>
          Category
          <input value={filters.category} maxLength={100} placeholder="All categories"
            onChange={(event) => updateFilter("category", event.target.value)} />
        </label>
        <label>
          Stock
          <select value={stock} onChange={(event) => changeView(planning, event.target.value)}>
            <option value="">All stock</option>
            <option value="reorder">Low or out of stock</option>
            <option value="in">In stock</option>
            <option value="low">Low stock</option>
            <option value="out">Out of stock</option>
          </select>
        </label>
        <label>
          Sort by
          <select value={filters.sort} onChange={(event) => updateFilter("sort", event.target.value)}>
            <option value="name">Name</option>
            <option value="price">Price</option>
            <option value="stock_quantity">Stock quantity</option>
          </select>
        </label>
        <label>
          Order
          <select value={filters.direction} onChange={(event) => updateFilter("direction", event.target.value)}>
            <option value="asc">Ascending</option>
            <option value="desc">Descending</option>
          </select>
        </label>
        <label>
          Page size
          <select value={filters.limit} onChange={(event) => updateFilter("limit", Number(event.target.value))}>
            {[10, 25, 50, 100].map((size) => <option key={size} value={size}>{size}</option>)}
          </select>
        </label>
      </div>

      {isAddOpen && (
        <div
          className="product-modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !saving)
              setIsAddOpen(false);
          }}
        >
          <section
            className="product-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="add-product-title"
          >
            <h2 id="add-product-title">Add product</h2>
            <p className="product-modal-subtitle">
              The catalog refreshes after saving. Current filters still apply.
            </p>
            <form onSubmit={handleAddProduct}>
              <label>
                Product name
                <input
                  autoFocus
                  required
                  maxLength={255}
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                />
              </label>
              <label>
                Category
                <input
                  maxLength={100}
                  value={form.category}
                  onChange={(e) =>
                    setForm({ ...form, category: e.target.value })
                  }
                />
              </label>
              <div className="product-modal-row">
                <label>
                  Price
                  <input
                    required
                    type="number"
                    min="0"
                    max="99999999.99"
                    step="0.01"
                    value={form.price}
                    onChange={(e) =>
                      setForm({ ...form, price: e.target.value })
                    }
                  />
                </label>
                <label>
                  Stock
                  <input
                    required
                    type="number"
                    min="0"
                    step="1"
                    value={form.stock_quantity}
                    onChange={(e) =>
                      setForm({ ...form, stock_quantity: e.target.value })
                    }
                  />
                </label>
              </div>
              {formError && (
                <p className="product-modal-error" role="alert">
                  {formError}
                </p>
              )}
              <div className="product-modal-actions">
                <button
                  className="product-modal-save"
                  type="submit"
                  disabled={saving}
                >
                  {saving ? "Saving..." : "Save product"}
                </button>
                <button
                  className="product-modal-cancel"
                  type="button"
                  onClick={() => setIsAddOpen(false)}
                  disabled={saving}
                >
                  Cancel
                </button>
              </div>
            </form>
          </section>
        </div>
      )}

      {planning ? (
        <div className="inventory-table" role="region" aria-label="Stock planning results" tabIndex={0}>
          <table>
            <thead>
              <tr>
                <th>Product</th>
                <th>On hand</th>
                <th>Reorder level</th>
                <th>Units per day</th>
                <th>Est. time left</th>
                <th>Suggested order</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={6}><Skeleton variant="rows">Loading stock estimates</Skeleton></td></tr>
              ) : error ? (
                <tr><td colSpan={6}><button type="button" onClick={() => setRevision((value) => value + 1)}>Retry</button></td></tr>
              ) : !items.length ? (
                <tr><td colSpan={6}>No active products match these filters.</td></tr>
              ) : items.map((item) => <StockPlan key={item.id} item={item} />)}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="product_table">
          <table>
            <colgroup>
              <col style={{ width: "25%" }} />
              <col style={{ width: "16%" }} />
              <col style={{ width: "10%" }} />
              <col style={{ width: "6%" }} />
              <col style={{ width: "10%" }} />
              <col style={{ width: "15%" }} />
              <col style={{ width: "18%" }} />
            </colgroup>

            <thead>
              <tr>
                <td colSpan={7} className="product-summary">
                  <div className="product-summary-items">
                    <strong>Products {summary.total}</strong>
                    <strong>Low stock {summary.low_stock}</strong>
                    <strong>In stock {summary.in_stock}</strong>
                    <strong>Out of stock {summary.out_of_stock}</strong>
                  </div>
                </td>
              </tr>

              <tr>
                <th>Product</th>
                <th>Category</th>
                <th>Price</th>
                <th>Stock</th>
                <th>Status</th>
                <th>Units YTD</th>
                <th>Revenue YTD</th>
              </tr>
            </thead>

            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={7}><Skeleton variant="rows">Loading products...</Skeleton></td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={7}>No products found.</td>
                </tr>
              ) : (
                items.map((item, index) => {
                  const status = getStatus(item);

                  return (
                    <tr
                      key={item.id}
                      className="product-row-enter"
                      style={{ "--row-index": index }}
                    >
                      <td className="product-name">{item.name}</td>

                      <td>{item.category || "Uncategorized"}</td>

                      <td className="number">{formatPrice(item.price)}</td>

                      <td className="number">{item.stock_quantity}</td>

                      <td>
                        <p
                          className={`item-status ${
                            status === "In stock" ? "green-status" : "red-status"
                          }`}
                        >
                          {status}
                        </p>
                      </td>

                      <td className="number">{item.units_ytd ?? 0}</td>

                      <td className="number">
                        {formatPrice(item.revenue_ytd ?? 0)}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      )}
      <Pagination pagination={pagination} loading={loading} onPageChange={(page) => {
        setLoading(true);
        setFilters((current) => ({ ...current, page }));
      }} />
    </div>
  );
}
