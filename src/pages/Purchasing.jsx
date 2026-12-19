import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { Plus, ArrowLeft } from "lucide-react";
import { readPurchasing, savePurchasing } from "../services/api";
import Pagination from "../components/ui/Pagination.jsx";
import Skeleton from "../components/ui/Skeleton.jsx";
import "./Purchasing.css";

const statuses = {
  draft: "Draft", placed: "Placed", partial: "Partially received",
  received: "Received", cancelled: "Cancelled",
};
const money = cents => (cents / 100).toLocaleString("en-PH", { style: "currency", currency: "PHP" });
const number = id => "PO-" + String(id).padStart(5, "0");
const orderPath = id => "purchase-orders/" + id;

function Load({ path, list = false, children }) {
  const [result, setResult] = useState(null);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      readPurchasing(path, controller.signal, list).then(
        data => { if (!controller.signal.aborted) setResult({ path, data }); },
        error => { if (!controller.signal.aborted) setResult({ path, error }); }
      );
    }, path.includes("search=") ? 180 : 0);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [path, list, retry]);

  if (result?.path !== path) return <Skeleton variant="rows">Loading...</Skeleton>;
  if (result.error) return <p role="alert">{result.error.message} <button type="button"
    onClick={() => { setResult(null); setRetry(retry + 1); }}>Retry</button></p>;
  return children(result.data);
}

function List({ resource, filters, children, empty }) {
  const [page, setPage] = useState(1);
  const path = resource + "?" + new URLSearchParams({ ...filters, page, limit: 8 });
  return <Load path={path} list>{({ data, pagination }) => <>
    {data.length ? data.map(children) : <p>{empty}</p>}
    {pagination?.totalPages > 1 && <Pagination pagination={pagination} onPageChange={setPage} />}
  </>}</Load>;
}

function useSave() {
  const navigate = useNavigate();
  const location = useLocation();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  async function save(path, body, done, method) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      done(await savePurchasing(path, body, method));
    } catch (problem) {
      setError(problem);
    } finally {
      setBusy(false);
    }
  }
  const feedback = busy ? <p role="status">Saving...</p> : error && <p role="alert">
    {error.message} {error.status === 409 && <button type="button" onClick={() => navigate(location.search, { replace: true })}>Reload order</button>}
  </p>;
  return { busy, feedback, save };
}

function Suppliers() {
  const [editing, setEditing] = useState(null);
  const [search, setSearch] = useState("");
  const [revision, setRevision] = useState(0);
  const { busy, feedback, save } = useSave();

  function submit(event) {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(event.currentTarget));
    save(editing.id ? "suppliers/" + editing.id : "suppliers", data, saved => {
      setSearch(saved.name);
      setRevision(revision + 1);
      setEditing(null);
    }, editing.id ? "PATCH" : "POST");
  }

  return <section>
    <div className="po-row">
      <input aria-label="Search suppliers" type="search" maxLength={150} placeholder="Search suppliers"
        value={search} onChange={e => setSearch(e.target.value)} />
      <button className="po-primary" disabled={busy} onClick={() => setEditing({})}><Plus size={16}/>Add supplier</button>
    </div>
    {editing && <form key={editing.id || "add"} onSubmit={submit}>
      <h2>{editing.id ? "Edit supplier" : "New supplier"}</h2>
      <div className="po-fields">
        <label>Supplier name<input name="name" defaultValue={editing.name} maxLength={150} required /></label>
        <label>Contact person<input name="contact" defaultValue={editing.contact} maxLength={120} /></label>
        <label>Phone<input name="phone" type="tel" defaultValue={editing.phone} maxLength={40} /></label>
        <label>Email<input name="email" type="email" defaultValue={editing.email} maxLength={255} /></label>
      </div>
      <div className="po-actions">
        <button className="po-primary" disabled={busy}>Save supplier</button>
        <button type="button" disabled={busy} onClick={() => setEditing(null)}>Close</button>
      </div>
    </form>}
    {feedback}
    {!feedback && revision > 0 && <p role="status">Supplier saved.</p>}
    <List key={revision + ":" + search} resource="suppliers" filters={{ search }}
      empty={search ? "No matching suppliers." : "Add a supplier to start your first order."}>
      {supplier => <div className="po-row" key={supplier.id}>
        <div><strong>{supplier.name}</strong> {!supplier.is_active && <span>Archived</span>}
          <small>{[supplier.contact, supplier.phone, supplier.email].filter(Boolean).join(" / ")}</small>
        </div>
        <div className="po-actions">
          <button disabled={busy} onClick={() => setEditing(supplier)}>Edit</button>
          <button disabled={busy} onClick={() => save("suppliers/" + supplier.id, { is_active: !supplier.is_active },
            () => setRevision(revision + 1), "PATCH")}>{supplier.is_active ? "Archive" : "Restore"}</button>
        </div>
      </div>}
    </List>
  </section>;
}

function Orders() {
  const [status, setStatus] = useState("");
  return <section>
    <div className="po-row">
      <select aria-label="Filter by status" value={status} onChange={e => setStatus(e.target.value)}>
        <option value="">All statuses</option>
        {Object.entries(statuses).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
      </select>
      <Link className="po-primary" to="?view=new"><Plus size={16}/>New order</Link>
    </div>
    <List key={status} resource="purchase-orders" filters={{ status }}
      empty={status ? "No orders with this status." : "No purchase orders yet. Start with a draft to review quantities and costs."}>
      {order => <Link key={order.id} to={"?order=" + order.id} className="po-row po-order">
        <div><strong>{number(order.id)}</strong><small>{order.supplier_name}</small></div>
        <div>{order.items_count} {order.items_count === 1 ? "product" : "products"}
          <small>{order.expected_on ? "Due " + order.expected_on : "No due date"}</small>
        </div>
        <span className={"po-badge " + order.status}>{statuses[order.status]}</span>
        <strong>{money(order.total_cents)}</strong>
      </Link>}
    </List>
  </section>;
}

function Picker({ products = false, choose, selected = [] }) {
  const [search, setSearch] = useState("");
  return <div className="po-picker">
    <input type="search" maxLength={120} aria-label={products ? "Search products" : "Search suppliers"}
      placeholder={products ? "Search by product or SKU" : "Search suppliers"} value={search}
      onChange={e => setSearch(e.target.value)} onKeyDown={e => { if (e.key === "Enter") e.preventDefault(); }} />
    <List key={search} resource={products ? "products" : "suppliers"} filters={{ search, is_active: 1, include_metrics: 0 }}
      empty={products || search ? "No matches." : <Link to="?view=suppliers">Add or restore a supplier</Link>}>
      {item => <button key={item.id} type="button" disabled={selected.includes(item.id)}
        onClick={() => choose(item)}>{item.name}{products && " / " + item.sku}</button>}
    </List>
  </div>;
}

function newLine(product, quantity = 1) {
  return { product_id: product.id, product_name: product.name, sku: product.sku, quantity, cost: "" };
}

function Draft({ order }) {
  const { state } = useLocation();
  const navigate = useNavigate();
  const [supplier, setSupplier] = useState(order && { id: order.supplier_id, name: order.supplier_name });
  const [lines, setLines] = useState(() => order
    ? order.items.map(item => ({ ...item, cost: (item.unit_cost_cents / 100).toFixed(2) }))
    : state?.product ? [newLine(state.product, state.quantity)] : []);
  const { save, busy, feedback } = useSave();
  const items = lines.map(line => ({
    product_id: line.product_id, quantity: Number(line.quantity), unit_cost_cents: Math.round(Number(line.cost) * 100),
  }));
  const total = items.reduce((sum, item) => sum + item.quantity * item.unit_cost_cents, 0);

  function submit(event) {
    event.preventDefault();
    if (!supplier || !lines.length) return;
    const data = new FormData(event.currentTarget);
    save(order ? orderPath(order.id) : "purchase-orders", {
      supplier_id: supplier.id, items, notes: data.get("notes"), expected_on: data.get("expected_on"), version: order?.version,
    }, saved => navigate("?order=" + saved.id, { replace: true, state: { message: "Draft saved." } }), order ? "PUT" : "POST");
  }

  function edit(line, changes) {
    setLines(lines.map(current => current === line ? { ...current, ...changes } : current));
  }

  return <form onSubmit={submit}>
    <h2>{order ? "Edit " + number(order.id) : "New purchase order"}</h2>
    <div className="po-fields">
      <div><h3>Supplier</h3>
        {supplier ? <div className="po-actions">{supplier.name}
          <button type="button" onClick={() => setSupplier(null)}>Change</button></div> : <Picker choose={setSupplier} />}
      </div>
      <label>Expected delivery<input type="date" name="expected_on" defaultValue={order?.expected_on || ""} /></label>
      <label>Notes<textarea name="notes" maxLength={500} defaultValue={order?.notes || ""} /></label>
    </div>
    <h3>Products</h3>
    {lines.length < 100 && <Picker products choose={item => setLines([...lines, newLine(item)])}
      selected={lines.map(line => line.product_id)} />}
    {lines.map((line, i) => <div className="po-row" key={line.product_id}>
      <div><strong>{line.product_name}</strong><small>{line.sku}</small></div>
      <label>Quantity<input required type="number" min="1" max="100000" value={line.quantity}
        onChange={e => edit(line, { quantity: e.target.value })} /></label>
      <label>Unit cost (PHP)<input required type="number" min="0.01" step="0.01" max="999999.99"
        value={line.cost} onChange={e => edit(line, { cost: e.target.value })} /></label>
      <strong>{money(items[i].quantity * items[i].unit_cost_cents)}</strong>
      <button type="button" onClick={() => setLines(lines.filter(item => item !== line))}>Remove</button>
    </div>)}
    <div className="po-row">
      <h2>Total {money(total)}</h2>
      <button className="po-primary" disabled={!supplier || !lines.length || busy}>Save draft</button>
    </div>
    {feedback}
  </form>;
}

function Detail({ initial }) {
  const { state } = useLocation();
  const [order, setOrder] = useState(initial);
  const [message, setMessage] = useState(state?.message);
  const { busy, feedback, save } = useSave();
  const draft = order.status === "draft";
  const receiving = ["placed", "partial"].includes(order.status);

  function action(name, success, data = {}) {
    setMessage("");
    save(orderPath(order.id) + "/" + name, { ...data, version: order.version }, updated => {
      setOrder(updated);
      setMessage(success);
    });
  }

  function receive(event) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const items = order.items.map(({ product_id }) => ({
      product_id, quantity: Number(data.get(String(product_id))),
    })).filter(item => item.quantity > 0);
    if (!items.length) return setMessage("Enter at least one received quantity.");
    action("receipts", "Delivery recorded and stock updated.", { items, reference: data.get("reference") });
  }

  return <section>
    <div className="po-row">
      <div><h2>{number(order.id)} / {order.supplier_name}</h2>
        <small>Created by {order.creator.name}{order.expected_on && " / Due " + order.expected_on}</small>
      </div>
      <span className={"po-badge " + order.status}>{statuses[order.status]}</span>
      <h2>{money(order.total_cents)}</h2>
    </div>
    {order.notes && <p>{order.notes}</p>}
    <form key={order.version} onSubmit={receive}>
      {order.items.map(item => <div className="po-row" key={item.product_id}>
        <div><strong>{item.product_name}</strong><small>{item.sku}</small></div>
        <div>{item.quantity} x {money(item.unit_cost_cents)}<small>{item.received} of {item.quantity} received</small></div>
        <strong>{money(item.quantity * item.unit_cost_cents)}</strong>
        {receiving && item.received < item.quantity && <label>Receive now
          <input type="number" min="0" max={item.quantity - item.received} placeholder="0" name={item.product_id}
            aria-label={"Receive " + item.product_name} />
        </label>}
      </div>)}
      {receiving && <div className="po-actions">
        <label>Delivery reference<input required name="reference" maxLength={80} placeholder="Delivery slip number" /></label>
        <button className="po-primary" disabled={busy}>Receive into stock</button>
      </div>}
    </form>
    {draft && <p>Placement locks this draft. Contact the supplier separately.</p>}
    <div className="po-actions">
      {draft && <>
        <Link to={"?order=" + order.id + "&view=edit"}>Edit draft</Link>
        <button className="po-primary" disabled={busy} onClick={() => action("place", "Order placed.")}>Place order</button>
      </>}
      {(draft || order.status === "placed") && <button disabled={busy} onClick={() => {
        if (window.confirm("Cancel " + number(order.id) + "? This cannot be undone.")) action("cancel", "Order cancelled.");
      }}>Cancel order</button>}
    </div>
    {feedback}
    {message && <p role="status">{message}</p>}
    {order.receipts.length > 0 && <h3>Delivery history</h3>}
    {order.receipts.map(receipt => <div className="po-row" key={receipt.id}>
      <div><strong>{receipt.reference}</strong><small>{receipt.receiver.name} / {new Date(receipt.created_at).toLocaleString("en-PH")}</small></div>
      <div>{receipt.items.map(item => <div key={item.product_id}>{item.product_name} x {item.quantity}</div>)}</div>
    </div>)}
  </section>;
}

export default function Purchasing() {
  const location = useLocation();
  const [params] = useSearchParams();
  const id = params.get("order");
  const view = params.get("view");
  const suppliers = view === "suppliers";
  return <div className="purchasing">
    <header><h1>Purchasing</h1>
      {id || view === "new" ? <Link to="/admin/purchasing"><ArrowLeft size={16}/>Purchase orders</Link> :
        <nav aria-label="Purchasing">
          <Link aria-current={!suppliers ? "page" : undefined} to="/admin/purchasing">Purchase orders</Link>
          <Link aria-current={suppliers ? "page" : undefined} to="?view=suppliers">Suppliers</Link>
        </nav>}
    </header>
    {id ? /^\d+$/.test(id) ? <Load key={location.key} path={orderPath(id)}>{order =>
      view === "edit" && order.status === "draft" ? <Draft order={order} /> : <Detail initial={order} />
    }</Load> : <p role="alert">Invalid order number.</p>
      : view === "new" ? <Draft /> : suppliers ? <Suppliers /> : <Orders />}
  </div>;
}
