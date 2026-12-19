import { act, waitFor, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";
import Dashboard, { StockAlerts } from "./Dashboard.jsx";
import Products from "./Products.jsx";
import { setAuthSession } from "../services/auth.js";
import { loginData, jsonResponse } from "../test/authFixtures.js";

const product = {
  id: 1, name: "Coffee", sku: "CF", stock_quantity: 4, reorder_level: 5, is_active: true,
  inventory: { history_days: 30, units_sold: 22, daily_units: 0.73, days_left: 5.5, suggested_units: 7 },
};
const results = {
  data: [product],
  summary: { total: 1, low_stock: 1, out_of_stock: 0, in_stock: 0 },
  pagination: { currentPage: 1, totalPages: 1 },
};

beforeEach(() => {
  setAuthSession(loginData());
  vi.stubGlobal("fetch", vi.fn());
});

function renderInventory(entry = "/admin") {
  render(
    <MemoryRouter initialEntries={[entry]}>
      <Routes>
        <Route path="/admin" element={<StockAlerts />} />
        <Route path="/admin/products" element={<Products />} />
      </Routes>
    </MemoryRouter>,
  );
}

it("opens alerts in the filtered stock plan without requesting year-to-date totals", async () => {
  const user = userEvent.setup();
  fetch.mockResolvedValueOnce(jsonResponse({ data: { notifications: { low_stock_alerts: true } } }))
    .mockResolvedValueOnce(jsonResponse(results))
    .mockResolvedValueOnce(jsonResponse(results));
  renderInventory();
  expect(screen.getByText("Checking stock levels")).toBeInTheDocument();
  await user.click(await screen.findByRole("link", { name: "Review all (1)" }));
  expect(await screen.findByText("7 units")).toBeVisible();
  expect(screen.getByText("5.5 days")).toBeVisible();
  expect(screen.getByLabelText("Stock")).toHaveValue("reorder");
  const urls = fetch.mock.calls.map(([url]) => new URL(url, "https://example.test"));
  expect(urls[1].searchParams.get("limit")).toBe("3");
  expect(Object.fromEntries(urls[2].searchParams)).toMatchObject({
    stock: "reorder", include_metrics: "0", include_inventory: "1", is_active: "1",
  });
});

it("does not request alerts when the user has disabled them", async () => {
  fetch.mockResolvedValueOnce(jsonResponse({ data: { notifications: { low_stock_alerts: false } } }));
  await act(async () => renderInventory());
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole("region", { name: "Stock alerts" })).not.toBeInTheDocument();
});

it("recovers from an alert failure and hides the panel if all stock is healthy", async () => {
  fetch.mockResolvedValueOnce(jsonResponse({}, 503))
    .mockResolvedValueOnce(jsonResponse({ data: { notifications: { low_stock_alerts: true } } }))
    .mockResolvedValueOnce(jsonResponse({ data: [], summary: { total: 0 } }));
  renderInventory();
  expect(await screen.findByRole("alert")).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Retry" }));
  expect(fetch).toHaveBeenCalledTimes(3);
  expect(screen.queryByRole("region", { name: "Stock alerts" })).not.toBeInTheDocument();
});

it("distinguishes missing history, depleted stock and adequate coverage", async () => {
  fetch.mockResolvedValueOnce(jsonResponse({ ...results, data: [
    { ...product, stock_quantity: 0, inventory: { history_days: 1, units_sold: 0, days_left: null, suggested_units: null } },
    { ...product, id: 2, name: "Tea", stock_quantity: 30, inventory: { ...product.inventory, days_left: 40.9, suggested_units: 0 } },
  ] }));
  renderInventory("/admin/products?view=stock");
  const empty = within(await screen.findByRole("row", { name: /Coffee/ }));
  expect(empty.getByText("Not enough history")).toBeVisible();
  expect(empty.getAllByText("Out of stock").length).toBeGreaterThan(0);
  expect(screen.getByText("Covered")).toBeVisible();
});

it("keeps period-independent sections and rechecks the dashboard on refocus", async () => {
  const user = userEvent.setup();
  const clock = vi.spyOn(Date, "now");
  fetch.mockImplementation(async (url) => {
    if (url.endsWith("settings"))
      return jsonResponse({ data: { notifications: { low_stock_alerts: false } } });
    if (url.includes("recent-sales")) return jsonResponse({ data: [] });
    if (url.includes("summary")) return jsonResponse({ data: { total_orders: 42 } });
    return jsonResponse({ data: {} });
  });
  render(<MemoryRouter><Dashboard /></MemoryRouter>);
  const count = (path) => fetch.mock.calls.filter(([url]) => url.includes(path)).length;
  await screen.findByText("42");
  await waitFor(() => expect(count("darts-forecast")).toBe(1));
  const now = Date.now();
  clock.mockReturnValue(now + 11_000);
  await user.click(screen.getByRole("button", { name: "Last 7 days" }));
  await screen.findByText("42");
  expect(count("summary")).toBe(2);
  expect(count("recent-sales")).toBe(1);
  expect(count("darts-forecast")).toBe(1);
  clock.mockReturnValue(now + 22_000);
  await act(async () => window.dispatchEvent(new Event("focus")));
  expect(count("summary")).toBe(3);
  expect(count("recent-sales")).toBe(2);
  expect(count("darts-forecast")).toBe(2);
  clock.mockRestore();
});
