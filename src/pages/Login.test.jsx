import { StrictMode } from "react";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";
import routes from "../router.jsx";
import { getAuthToken, setAuthSession } from "../services/auth.js";
import { getCurrentUser } from "../services/api.js";
import { jsonResponse, loginData } from "../test/authFixtures.js";

// Keep the router, auth guard and layout real while isolating auth requests
// from the unrelated data requests made by protected pages.
vi.mock("./Dashboard.jsx", () => ({ default: () => null }));
vi.mock("./Sales.jsx", () => ({ default: () => null }));
vi.mock("./Forecasting.jsx", () => ({ default: () => null }));
vi.mock("./Analytics.jsx", () => ({ default: () => null }));
vi.mock("./Reports.jsx", () => ({ default: () => null }));

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn());
});

function renderApp(entry = "/") {
  const router = createMemoryRouter(routes, { initialEntries: [entry] });
  render(
    <StrictMode>
      <RouterProvider router={router} />
    </StrictMode>,
  );
  return router;
}

async function fillLogin(user) {
  await user.type(await screen.findByLabelText("Email"), "owner@example.com");
  await user.type(screen.getByLabelText("Password"), "test-only-password");
}

it.each([
  "/admin",
  "/admin/sales",
  "/admin/products",
  "/admin/cashier",
  "/admin/analytics",
  "/admin/forecasting",
  "/admin/reports",
  "/admin/settings",
  "/admin/transaction",
])(
  "protects direct navigation to %s without mounting the admin layout",
  async (path) => {
    const router = renderApp(path);
    expect(
      await screen.findByRole("heading", { name: "Sign in" }),
    ).toBeVisible();
    expect(router.state.location.pathname).toBe("/");
    expect(router.state.location.state.from).toBe(path);
    expect(
      screen.queryByRole("button", { name: "Sign out" }),
    ).not.toBeInTheDocument();
    expect(fetch).not.toHaveBeenCalled();
  },
);

it("validates empty and malformed inputs without calling the backend", async () => {
  const user = userEvent.setup();
  renderApp();
  await user.click(await screen.findByRole("button", { name: "Sign in" }));
  expect(screen.getByText("Enter your email address.")).toBeVisible();
  expect(screen.getByText("Enter your password.")).toBeVisible();
  expect(screen.getByLabelText("Email")).toHaveFocus();
  await user.type(screen.getByLabelText("Email"), "not-an-email");
  await user.type(screen.getByLabelText("Password"), "test-only-password");
  await user.click(screen.getByRole("button", { name: "Sign in" }));
  expect(screen.getByText("Enter a valid email address.")).toBeVisible();
  expect(fetch).not.toHaveBeenCalled();
});

it("shows loading, prevents duplicate submissions, and restores the requested admin page", async () => {
  const user = userEvent.setup();
  let resolveLogin;
  fetch.mockReturnValueOnce(
    new Promise((resolve) => {
      resolveLogin = resolve;
    }),
  );
  const router = renderApp("/admin/sales?period=7d");
  await screen.findByRole("heading", { name: "Sign in" });
  await fillLogin(user);
  await user.dblClick(screen.getByRole("button", { name: "Sign in" }));
  expect(screen.getByRole("button", { name: "Signing in…" })).toBeDisabled();
  expect(screen.getByLabelText("Password")).toBeDisabled();
  expect(fetch).toHaveBeenCalledTimes(1);

  await act(async () => resolveLogin(jsonResponse({ data: loginData() })));
  expect(await screen.findByRole("button", { name: "Sign out" })).toBeVisible();
  expect(router.state.location.pathname).toBe("/admin/sales");
  expect(router.state.location.search).toBe("?period=7d");
  expect(screen.getByText("Store Owner")).toBeVisible();
});

it.each([
  [
    401,
    { message: "The provided credentials are incorrect." },
    {},
    /email or password is incorrect/i,
  ],
  [
    422,
    { message: "Invalid data.", errors: { email: ["This email is invalid."] } },
    {},
    /check the highlighted fields/i,
  ],
  [
    429,
    { message: "Too many attempts." },
    { "Retry-After": "45" },
    /try again in 45 seconds/i,
  ],
  [500, { message: "Internal details" }, {}, /temporarily unavailable/i],
])(
  "handles HTTP %s without leaving login",
  async (status, body, headers, message) => {
    const user = userEvent.setup();
    fetch.mockResolvedValueOnce(jsonResponse(body, status, headers));
    const router = renderApp();
    await fillLogin(user);
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(message);
    if (status === 422) {
      expect(screen.getByText("This email is invalid.")).toBeVisible();
      expect(screen.getByLabelText("Email")).toHaveAttribute(
        "aria-invalid",
        "true",
      );
    }
    expect(screen.getByRole("button", { name: "Sign in" })).toBeEnabled();
    expect(router.state.location.pathname).toBe("/");
    expect(getAuthToken()).toBeNull();
  },
);

it("allows retrying after a network failure", async () => {
  const user = userEvent.setup();
  fetch.mockRejectedValueOnce(new TypeError("Failed to fetch"));
  renderApp();
  await fillLogin(user);
  await user.click(screen.getByRole("button", { name: "Sign in" }));
  expect(await screen.findByRole("alert")).toHaveTextContent(
    /check your connection/i,
  );
  fetch.mockResolvedValueOnce(jsonResponse({ data: loginData() }));
  await user.click(screen.getByRole("button", { name: "Sign in" }));
  expect(await screen.findByRole("button", { name: "Sign out" })).toBeVisible();
});

it("redirects a signed-in user away from login and ignores external return URLs", async () => {
  setAuthSession(loginData());
  const router = renderApp({
    pathname: "/",
    state: { from: "https://example.com" },
  });
  await screen.findByRole("button", { name: "Sign out" });
  expect(router.state.location.pathname).toBe("/admin");
  expect(fetch).not.toHaveBeenCalled();
});

it("logs out through the API and keeps admin routes protected on back navigation", async () => {
  const user = userEvent.setup();
  setAuthSession(loginData());
  fetch.mockResolvedValueOnce(
    jsonResponse({ message: "Logged out successfully." }),
  );
  const router = renderApp("/admin");
  await user.click(await screen.findByRole("link", { name: "Sales" }));
  await user.click(screen.getByRole("button", { name: "Sign out" }));
  expect(await screen.findByRole("heading", { name: "Sign in" })).toBeVisible();
  expect(getAuthToken()).toBeNull();
  await act(async () => router.navigate(-1));
  expect(screen.getByRole("heading", { name: "Sign in" })).toBeVisible();
  expect(
    screen.queryByRole("button", { name: "Sign out" }),
  ).not.toBeInTheDocument();
});

it("redirects a rejected session to login and permits reauthentication", async () => {
  const user = userEvent.setup();
  setAuthSession(loginData());
  const router = renderApp("/admin/reports");
  await screen.findByRole("button", { name: "Sign out" });
  fetch.mockResolvedValueOnce(
    jsonResponse({ message: "Unauthenticated." }, 401),
  );
  await act(async () => {
    await expect(getCurrentUser()).rejects.toMatchObject({ status: 401 });
  });
  expect(await screen.findByRole("status")).toHaveTextContent(
    /session has ended/i,
  );
  expect(router.state.location.pathname).toBe("/");
  fetch.mockResolvedValueOnce(
    jsonResponse({ data: loginData({ token: "2|new-secret" }) }),
  );
  await fillLogin(user);
  await user.click(screen.getByRole("button", { name: "Sign in" }));
  await waitFor(() =>
    expect(router.state.location.pathname).toBe("/admin/reports"),
  );
});

it("redirects an idle session when its advertised expiry is reached", async () => {
  setAuthSession(loginData());
  const router = renderApp("/admin");
  await screen.findByRole("button", { name: "Sign out" });

  vi.useFakeTimers();
  await act(async () => {
    setAuthSession(loginData({ expires_at: new Date(Date.now() + 1000).toISOString() }));
    await vi.advanceTimersByTimeAsync(1001);
  });
  vi.useRealTimers();
  expect(await screen.findByRole("heading", { name: "Sign in" })).toBeVisible();
  expect(screen.getByRole("status")).toHaveTextContent(/session has expired/i);
  expect(router.state.location.pathname).toBe("/");
});

it("shows an honest warning after an offline logout and clears local authentication", async () => {
  const user = userEvent.setup();
  setAuthSession(loginData());
  fetch.mockRejectedValueOnce(new TypeError("Failed to fetch"));
  renderApp("/admin");
  await user.click(await screen.findByRole("button", { name: "Sign out" }));
  expect(await screen.findByRole("status")).toHaveTextContent(
    /server could not confirm logout/i,
  );
  expect(getAuthToken()).toBeNull();
});
