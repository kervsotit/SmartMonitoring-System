import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import Products from "./Products.jsx";
import Cashier from "./Cashier.jsx";
import { createProduct, createSale, getProducts } from "../services/api.js";

vi.mock("../services/api.js", () => ({
  getProducts: vi.fn(), createProduct: vi.fn(), createSale: vi.fn(),
}));

function pageResult(page = 1) {
  return {
    data: [{ id: page, name: `Product ${page}`, sku: `SKU-${page}`, category: "Snacks", price: "10.00", is_active: true, stock_quantity: 20, reorder_level: 5 }],
    last_page: 50,
    pagination: { currentPage: page, pageSize: 10, totalRecords: 500, totalPages: 50, hasNextPage: page < 50, hasPreviousPage: page > 1 },
    summary: { total: 500, low_stock: 12, in_stock: 480, out_of_stock: 8 },
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  getProducts.mockImplementation(async ({ page }) => pageResult(page));
});

describe("catalog pagination", () => {
  it("loads one page, navigates, and resets search, filters and page size", async () => {
    const user = userEvent.setup();
    render(<MemoryRouter><Products /></MemoryRouter>);
    await screen.findByText("Product 1");
    expect(getProducts).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Products 500")).toBeInTheDocument();
    expect(screen.getByText("Low stock 12")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Next" }));
    await screen.findByText("Product 2");
    expect(getProducts).toHaveBeenCalledTimes(2);
    expect(screen.queryByText("Product 1")).not.toBeInTheDocument();
    await user.type(screen.getByLabelText("Search products"), "coffee");
    await waitFor(() => expect(getProducts).toHaveBeenLastCalledWith(expect.objectContaining({ page: 1, search: "coffee" }), expect.any(AbortSignal)));
    await user.selectOptions(screen.getByLabelText("Stock"), "low");
    await waitFor(() => expect(getProducts).toHaveBeenLastCalledWith(expect.objectContaining({ page: 1, stock: "low" }), expect.any(AbortSignal)));
    await user.selectOptions(screen.getByLabelText("Page size"), "25");
    await waitFor(() => expect(getProducts).toHaveBeenLastCalledWith(expect.objectContaining({ page: 1, limit: 25 }), expect.any(AbortSignal)));
  });

  it("refetches the first page after adding a product instead of appending beyond the page limit", async () => {
    const user = userEvent.setup();
    createProduct.mockResolvedValue({ id: 999, name: "New product" });
    render(<MemoryRouter><Products /></MemoryRouter>);
    await screen.findByText("Product 1");
    await user.click(screen.getByRole("button", { name: "Add product" }));
    const dialog = within(screen.getByRole("dialog"));
    await user.type(dialog.getByLabelText("Product name"), "New product");
    await user.type(dialog.getByLabelText("Price"), "10");
    await user.type(dialog.getByLabelText("Stock"), "20");
    await user.click(dialog.getByRole("button", { name: "Save product" }));
    await waitFor(() => expect(getProducts).toHaveBeenCalledTimes(2));
    expect(screen.queryByText("New product")).not.toBeInTheDocument();
  });

  it("keeps the cashier on the requested page after the initial debounce interval", async () => {
    vi.useFakeTimers();
    await act(async () => { render(<Cashier />); });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Next" }));
    });
    await act(async () => vi.advanceTimersByTimeAsync(300));
    expect(screen.getByRole("button", { name: "Add Product 2" })).toBeVisible();
    expect(getProducts).toHaveBeenCalledTimes(2);
  });

  it("preserves the cashier cart across pages and refreshes only the visible page after checkout", async () => {
    const user = userEvent.setup();
    createSale.mockResolvedValue({ id: 1, reference: "TXN-1", items: [], total: "10.00" });
    render(<Cashier />);
    await screen.findByRole("button", { name: "Add Product 1" });
    expect(getProducts).toHaveBeenCalledTimes(1);
    expect(getProducts).toHaveBeenLastCalledWith(expect.objectContaining({ page: 1, is_active: 1, include_metrics: 0 }), expect.any(AbortSignal));
    await user.click(screen.getByRole("button", { name: "Add Product 1" }));
    await user.click(screen.getByRole("button", { name: "Next" }));
    await screen.findByRole("button", { name: "Add Product 2" });
    expect(screen.getByText("Product 1")).toBeInTheDocument();
    await user.type(screen.getByLabelText("Cash received"), "10");
    await user.click(screen.getByRole("button", { name: "PAY NOW" }));
    await waitFor(() => expect(createSale).toHaveBeenCalledWith({ payment_method: "cash", items: [{ product_id: 1, quantity: 1 }] }));
    await waitFor(() => expect(getProducts).toHaveBeenCalledTimes(3));
    expect(getProducts).toHaveBeenLastCalledWith(expect.objectContaining({ page: 2 }), expect.any(AbortSignal));
    await user.type(screen.getByRole("textbox", { name: "Search products" }), "coffee");
    await waitFor(() => expect(getProducts).toHaveBeenLastCalledWith(expect.objectContaining({ page: 1, search: "coffee" }), expect.any(AbortSignal)));
  });

  it("shows request failures without retaining stale product buttons", async () => {
    const user = userEvent.setup();
    render(<Cashier />);
    await screen.findByRole("button", { name: "Add Product 1" });
    getProducts.mockRejectedValue(new Error("Unable to retrieve records."));
    await user.click(screen.getByRole("button", { name: "Next" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Unable to retrieve records.");
    expect(screen.queryByRole("button", { name: "Add Product 1" })).not.toBeInTheDocument();
  });
});
