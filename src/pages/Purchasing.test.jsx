import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";
import Purchasing from "./Purchasing.jsx";
import { setAuthSession } from "../services/auth.js";
import { loginData, jsonResponse } from "../test/authFixtures.js";

const item = { product_id: 7, product_name: "Coffee", sku: "CF", quantity: 5, received: 0, unit_cost_cents: 125 };
const order = {
  id: 8, supplier_id: 1, supplier_name: "North", total_cents: 625, creator: { name: "Sam" },
  version: 2, status: "placed", items: [item], receipts: [],
};

beforeEach(() => {
  setAuthSession(loginData());
  vi.stubGlobal("fetch", vi.fn());
});

function open(entry) {
  render(<MemoryRouter initialEntries={[entry]}><Purchasing /></MemoryRouter>);
  return userEvent.setup();
}

it("prefills the stock suggestion and submits a draft in cents", async () => {
  fetch.mockImplementation(async (url, options) => {
    if (url.includes("suppliers?")) return jsonResponse({ data: [{ id: 1, name: "North" }] });
    if (url.includes("products?")) return jsonResponse({ data: [] });
    if (options.method === "POST") return jsonResponse({ data: { id: 8 } });
    return jsonResponse({ data: { ...order, status: "draft" } });
  });
  const user = open({ pathname: "/admin/purchasing", search: "?view=new", state: {
    product: { id: 7, name: "Coffee", sku: "CF" }, quantity: 5,
  } });
  expect(screen.getByLabelText("Quantity")).toHaveValue(5);
  await user.click(await screen.findByRole("button", { name: "North" }));
  await user.type(screen.getByLabelText("Unit cost (PHP)"), "1.25");
  await user.click(screen.getByText("Save draft"));
  expect(await screen.findByText("Place order")).toBeVisible();
  const request = fetch.mock.calls.find(([, options]) => options.method === "POST")[1];
  expect(JSON.parse(request.body).items).toEqual([{ product_id: 7, quantity: 5, unit_cost_cents: 125 }]);
});

it("resets the delivery and restricts subsequent receiving to the balance", async () => {
  fetch.mockResolvedValueOnce(jsonResponse({ data: order })).mockResolvedValueOnce(jsonResponse({
    data: { ...order, version: 3, status: "partial", items: [{ ...item, received: 2 }] },
  }));
  const user = open("/admin/purchasing?order=8");
  await user.type(await screen.findByLabelText("Receive Coffee"), "2");
  await user.type(screen.getByLabelText("Delivery reference"), "DR1");
  await user.click(screen.getByText("Receive into stock"));
  expect(await screen.findByText("Partially received")).toBeVisible();
  expect(screen.getByLabelText("Receive Coffee")).toHaveAttribute("max", "3");
  expect(screen.getByLabelText("Delivery reference")).toHaveValue("");
  expect(screen.queryByText("Cancel order")).toBeNull();
  expect(JSON.parse(fetch.mock.calls[1][1].body)).toEqual({
    reference: "DR1", version: 2, items: [{ product_id: 7, quantity: 2 }],
  });
});

it("refreshes stale orders without reloading the signed-in session", async () => {
  fetch.mockResolvedValueOnce(jsonResponse({ data: order }))
    .mockResolvedValueOnce(new Response(JSON.stringify({ message: "Order changed" }), { status: 409 }))
    .mockResolvedValueOnce(jsonResponse({ data: { ...order, status: "cancelled" } }));
  const user = open("/admin/purchasing?order=8");
  await user.type(await screen.findByLabelText("Receive Coffee"), "1");
  await user.type(screen.getByLabelText("Delivery reference"), "DR1");
  await user.click(screen.getByText("Receive into stock"));
  await user.click(await screen.findByText("Reload order"));
  expect(await screen.findByText("Cancelled")).toBeVisible();
  expect(screen.queryByText("Receive into stock")).toBeNull();
});
