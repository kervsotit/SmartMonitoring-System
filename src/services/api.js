import { clearAuthSession, getAuthToken, setAuthSession, subscribeToAuth } from "./auth.js";

// Keep requests on the API routes so they bypass web-session CSRF middleware.
const configuredApiBaseUrl = (
  import.meta.env.VITE_API_BASE_URL || import.meta.env.VITE_API_URL || "/api"
).replace(/\/+$/, "");
const API_BASE_URL = /\/api$/i.test(configuredApiBaseUrl)
  ? configuredApiBaseUrl
  : `${configuredApiBaseUrl}/api`;
const RESPONSE_CACHE_TTL = 10_000;
const responseCache = new Map();
const pendingReads = new Map();

function invalidate(resources) {
  for (const cache of [responseCache, pendingReads]) {
    for (const [key, entry] of cache) {
      if (!resources || resources.includes(entry.resource)) cache.delete(key);
    }
  }
}

subscribeToAuth(() => invalidate());

function affectedResources(path) {
  const resource = path.split("/")[0];
  if (resource === "settings") return ["settings", "user"];
  if (resource === "suppliers") return ["suppliers"];
  if (resource === "purchase-orders") {
    return path.endsWith("/receipts")
      ? ["purchase-orders", "products", "sales", "dashboard"]
      : ["purchase-orders"];
  }
  if (resource === "products" || resource === "sales")
    return ["products", "sales", "dashboard"];
  // Unknown mutations may affect any resource.
  return undefined;
}

function subscribeToRead(entry, signal) {
  entry.consumers++;
  return new Promise((resolve, reject) => {
    function cancel() {
      if (--entry.consumers === 0) entry.controller.abort();
      reject(new DOMException("The request was aborted.", "AbortError"));
    }
    signal?.addEventListener("abort", cancel, { once: true });
    entry.promise.then(resolve, reject).finally(() => {
      signal?.removeEventListener("abort", cancel);
    });
  });
}

export class ApiError extends Error {
  constructor(message, status = 0, errors = {}, retryAfter = null) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.errors = errors;
    this.retryAfter = retryAfter;
  }
}

export async function apiRequest(path, options = {}) {
  const {
    authenticated = true,
    invalidateSession = true,
    unwrapData = true,
    fresh = false,
    ...requestOptions
  } = options;

  const cleanPath = path.replace(/^\/+/, "");
  const method = (requestOptions.method || "GET").toUpperCase();
  const requestToken = authenticated ? getAuthToken() : null;
  if (authenticated && !requestToken)
    throw new ApiError("Please sign in to continue.", 401);
  if (requestOptions.signal?.aborted) {
    throw new DOMException("The request was aborted.", "AbortError");
  }
  const requestUrl = `${API_BASE_URL}/${cleanPath}`;

  const send = (signal) => sendRequest({
    requestUrl, cleanPath, requestOptions, requestToken, authenticated,
    invalidateSession, unwrapData, signal, fresh,
  });
  const { signal } = requestOptions;
  if (method !== "GET") {
    const affected = affectedResources(cleanPath);
    invalidate(affected);
    try {
      return await send(signal);
    } finally {
      // Reads started during a write can still reflect the previous state.
      if (requestToken === getAuthToken()) invalidate(affected);
    }
  }

  const key = JSON.stringify([requestToken, requestUrl, unwrapData, invalidateSession]);
  const cached = responseCache.get(key);
  if (!fresh && cached?.expiresAt > Date.now()) return cached.result;
  responseCache.delete(key);
  const pending = pendingReads.get(key);
  if (pending && !pending.controller.signal.aborted && (!fresh || pending.fresh))
    return subscribeToRead(pending, signal);

  const resource = cleanPath.split(/[/?]/)[0];
  const entry = { resource, fresh, consumers: 0, controller: new AbortController() };
  pendingReads.set(key, entry);
  entry.promise = send(entry.controller.signal).then((result) => {
    // An invalidation or a newer refresh detaches this request from the cache.
    if (pendingReads.get(key) === entry && !entry.controller.signal.aborted) {
      if (responseCache.size >= 100)
        responseCache.delete(responseCache.keys().next().value);
      responseCache.set(key, { resource, result, expiresAt: Date.now() + RESPONSE_CACHE_TTL });
    }
    return result;
  }).finally(() => {
    if (pendingReads.get(key) === entry) pendingReads.delete(key);
  });
  return subscribeToRead(entry, signal);
}

async function sendRequest({
  requestUrl, cleanPath, requestOptions, requestToken, authenticated,
  invalidateSession, unwrapData, signal: callerSignal, fresh,
}) {
  const headers = new Headers(requestOptions.headers);
  if (fresh) headers.set("Cache-Control", "no-cache");
  headers.set("Accept", "application/json");
  if (requestOptions.body && !(requestOptions.body instanceof FormData))
    headers.set("Content-Type", "application/json");
  if (requestToken) headers.set("Authorization", `Bearer ${requestToken}`);
  let response;
  const timeoutSignal = AbortSignal.timeout(60000);
  const signal = callerSignal ? AbortSignal.any([callerSignal, timeoutSignal]) : timeoutSignal;

  try {
    response = await fetch(requestUrl, {
      ...requestOptions,
      headers,
      credentials: "omit",
      signal,
    });
  } catch (error) {
    if (callerSignal?.aborted && !timeoutSignal.aborted) throw error;
    if (timeoutSignal.aborted || error.name === "TimeoutError") {
      throw new ApiError(`Request to ${cleanPath} timed out after 60 seconds.`);
    }
    if (error.name === "AbortError") throw error;
    throw new ApiError(
      "Unable to reach SmartSales. Check your connection and try again.",
    );
  }
  const result = await response.json().catch(() => null);
  if (response.status === 401 && requestToken && invalidateSession)
    clearAuthSession(
      "Your session has ended. Please sign in again.",
      requestToken,
    );
  if (!response.ok) {
    const validationErrors = result?.errors
      ? Object.values(result.errors).flat().join(" ")
      : null;
    throw new ApiError(
      validationErrors ||
        result?.message ||
        `API request failed with status ${response.status}`,
      response.status,
      result?.errors ?? {},
      response.headers.get("Retry-After"),
    );
  }
  if (authenticated && requestToken !== getAuthToken())
    throw new ApiError("Your session has changed. Please try again.", 401);
  if (result === null && response.status !== 204)
    throw new ApiError(
      "The server returned an invalid response. Please try again.",
      response.status,
    );
  return unwrapData ? (result?.data ?? result) : result;
}

export async function login(email, password) {
  const data = await apiRequest("login", {
    method: "POST",
    authenticated: false,
    body: JSON.stringify({ email, password }),
  });
  setAuthSession(data);
}
export async function logout() {
  const requestToken = getAuthToken();
  if (!requestToken) return;
  let message = null;
  try {
    await apiRequest("logout", { method: "POST", invalidateSession: false });
  } catch (error) {
    if (error.status !== 401)
      message =
        "You are signed out on this device, but the server could not confirm logout. The previous token may remain valid until it expires.";
  } finally {
    clearAuthSession(message, requestToken);
  }
}
export function getSettings(signal) {
  return apiRequest("settings", { signal });
}

export function saveSettings(settings, signal) {
  return apiRequest("settings", {
    method: "PUT",
    body: JSON.stringify(settings),
    signal,
  });
}
export function getCurrentUser() {
  return apiRequest("user");
}
export async function gotProducts() {
  return apiRequest("products");
}
export function getDashboardSummary(period = "30d", signal) {
  return apiRequest(`dashboard/summary?${new URLSearchParams({ period })}`, { signal });
}
export function getSalesPerformance(period = "30d", signal, fresh = false) {
  return apiRequest(
    `dashboard/sales-performance?${new URLSearchParams({ period })}`,
    { signal, fresh },
  );
}

export function getSalesByCategory(period = "30d", signal) {
  return apiRequest(
    `dashboard/sales-by-category?${new URLSearchParams({ period })}`,
    { signal },
  );
}
export function getTopProducts(period = "30d", signal, fresh = false) {
  return apiRequest(
    `dashboard/top-products?${new URLSearchParams({ period })}`,
    { signal, fresh },
  );
}
export function getProductPerformance(period = "30d", signal) {
  return apiRequest(
    `dashboard/product-performance?${new URLSearchParams({ period })}`,
    { signal },
  );
}
export function getDartsForecast(horizon = 90, signal) {
  const params = new URLSearchParams({ horizon: String(horizon) });
  return apiRequest(`dashboard/darts-forecast?${params}`, { signal });
}
export async function getForecast() {
  return apiRequest("dashboard/forecast");
}
export async function getRecentSales(signal) {
  return apiRequest("dashboard/recent-sales?limit=6", { signal });
}
export function readPurchasing(path, signal, list = false) {
  return apiRequest(path, { signal, fresh: !list, unwrapData: !list });
}

export function savePurchasing(path, data, method = "POST") {
  return apiRequest(path, { method, body: JSON.stringify(data) });
}

export function getProducts(filters = 1, signal) {
  const params = new URLSearchParams();
  const values = typeof filters === "number" ? { page: filters } : filters;
  for (const [key, value] of Object.entries(values)) {
    if (value !== "" && value != null)
      params.set(key, String(typeof value === "boolean" ? Number(value) : value));
  }
  return apiRequest(`products?${params}`, { unwrapData: false, signal });
}

export async function getStockAlerts(signal) {
  const settings = await getSettings(signal);
  if (settings.notifications?.low_stock_alerts === false) return null;
  return getProducts({
    stock: "reorder",
    sort: "stock_quantity",
    direction: "asc",
    limit: 3,
    include_metrics: false,
  }, signal);
}
export function createProduct(product) {
  return apiRequest("products", {
    method: "POST",
    body: JSON.stringify(product),
  });
}
export function createSale(sale) {
  return apiRequest("sales", { method: "POST", body: JSON.stringify(sale) });
}

export function getSale(id, signal) {
  return apiRequest(`sales/${encodeURIComponent(id)}`, { signal });
}
export function getSales(filters = {}, signal) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value !== "" && value != null) params.set(key, String(value));
  }
  return apiRequest(`sales?${params}`, { unwrapData: false, signal });
}
