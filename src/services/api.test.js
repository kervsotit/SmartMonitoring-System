import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createSale, getSettings, readPurchasing, getSalesPerformance, apiRequest, getCurrentUser, getProducts, gotProducts, login, logout } from './api.js';
import { clearAuthSession, getAuthSession, getAuthToken, setAuthSession } from './auth.js';
import { jsonResponse, loginData } from '../test/authFixtures.js';

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn());
});

it('reuses GET responses only within the session that fetched them', async () => {
  fetch.mockResolvedValueOnce(jsonResponse({ data: [{ id: 1 }] }))
    .mockResolvedValueOnce(jsonResponse({ data: [{ id: 2 }] }));
  setAuthSession(loginData());
  expect(await gotProducts()).toEqual([{ id: 1 }]);
  expect(await gotProducts()).toEqual([{ id: 1 }]);
  expect(fetch).toHaveBeenCalledTimes(1);

  clearAuthSession();
  setAuthSession(loginData());
  expect(await gotProducts()).toEqual([{ id: 2 }]);
  expect(fetch).toHaveBeenCalledTimes(2);
});

it('preserves pagination metadata, filters, cancellation and numeric page compatibility', async () => {
  setAuthSession(loginData());
  const payload = { success: true, data: [{ id: 1 }], pagination: { currentPage: 2, pageSize: 25, totalRecords: 26, totalPages: 2, hasNextPage: false, hasPreviousPage: true } };
  fetch.mockImplementation(async () => jsonResponse(payload));
  const controller = new AbortController();
  expect(await getProducts({ page: 2, limit: 25, search: 'Tea & coffee', category: '', is_active: false }, controller.signal)).toEqual(payload);
  const query = new URL(fetch.mock.calls[0][0], 'https://example.test').searchParams;
  expect(Object.fromEntries(query)).toEqual({ page: '2', limit: '25', search: 'Tea & coffee', is_active: '0' });
  const waiting = Promise.withResolvers();
  fetch.mockReturnValueOnce(waiting.promise);
  const pending = getProducts(3, controller.signal);
  controller.abort();
  await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
  expect(fetch.mock.calls[1][1].signal.aborted).toBe(true);
  waiting.resolve(jsonResponse(payload));
  await getProducts(2);
  expect(fetch.mock.calls[2][0]).toBe('/api/products?page=2');
});

describe('bearer authentication requests', () => {
  it('logs in without credentials and attaches the complete token to existing API helpers', async () => {
    const localWrite = vi.spyOn(Storage.prototype, 'setItem');
    fetch.mockResolvedValueOnce(jsonResponse({ data: loginData() }));

    await login('owner@example.com', 'test-only-password');

    const [url, request] = fetch.mock.calls[0];
    expect(url).toBe('/api/login');
    expect(request.method).toBe('POST');
    expect(request.credentials).toBe('omit');
    expect(request.headers.get('Authorization')).toBeNull();
    expect(request.headers.get('Accept')).toBe('application/json');
    expect(JSON.parse(request.body)).toEqual({ email: 'owner@example.com', password: 'test-only-password' });
    expect(localWrite).not.toHaveBeenCalled();

    fetch.mockResolvedValueOnce(jsonResponse({ data: [{ id: 1 }] }));
    expect(await gotProducts()).toEqual([{ id: 1 }]);
    expect(fetch.mock.calls[1][1].headers.get('Authorization')).toBe('Bearer 1|test-only-secret');

    fetch.mockResolvedValueOnce(jsonResponse(loginData().user));
    expect(await getCurrentUser()).toEqual(loginData().user);
  });

  it('never sends a protected request when there is no token', async () => {
    await expect(gotProducts()).rejects.toMatchObject({ status: 401 });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('starts signed out when the application modules reload', async () => {
    setAuthSession(loginData());
    vi.resetModules();
    const reloadedAuth = await import('./auth.js');
    expect(reloadedAuth.getAuthToken()).toBeNull();
    expect(reloadedAuth.getAuthSession().user).toBeNull();
  });

  it('clears a rejected session and preserves Laravel error details', async () => {
    setAuthSession(loginData());
    fetch.mockResolvedValueOnce(jsonResponse({ message: 'Unauthenticated.' }, 401));

    await expect(getCurrentUser()).rejects.toMatchObject({ status: 401, message: 'Unauthenticated.' });
    expect(getAuthToken()).toBeNull();
    expect(getAuthSession().message).toMatch(/sign in again/i);
  });

  it('does not treat a forbidden response as an expired session', async () => {
    setAuthSession(loginData());
    fetch.mockResolvedValueOnce(jsonResponse({ message: 'Forbidden.' }, 403));
    await expect(gotProducts()).rejects.toMatchObject({ status: 403 });
    expect(getAuthToken()).toBe('1|test-only-secret');
  });

  it('does not clear a new session when an older request returns 401', async () => {
    setAuthSession(loginData());
    let resolveRequest;
    fetch.mockReturnValueOnce(new Promise((resolve) => { resolveRequest = resolve; }));
    const pending = getCurrentUser();
    setAuthSession(loginData({ token: '2|new-secret' }));
    resolveRequest(jsonResponse({ message: 'Unauthenticated.' }, 401));
    await expect(pending).rejects.toMatchObject({ status: 401 });
    expect(getAuthToken()).toBe('2|new-secret');
  });

  it('discards successful responses belonging to a previous session', async () => {
    setAuthSession(loginData());
    let resolveRequest;
    fetch.mockReturnValueOnce(new Promise((resolve) => { resolveRequest = resolve; }));
    const pending = gotProducts();
    setAuthSession(loginData({ token: '2|new-secret' }));
    resolveRequest(jsonResponse({ data: ['previous account data'] }));
    await expect(pending).rejects.toMatchObject({ status: 401, message: expect.stringContaining('changed') });
    expect(getAuthToken()).toBe('2|new-secret');
  });

  it('expires idle sessions and does not send expired tokens', async () => {
    vi.useFakeTimers();
    setAuthSession(loginData({ expires_at: new Date(Date.now() + 1000).toISOString() }));
    await vi.advanceTimersByTimeAsync(1001);
    expect(getAuthSession().user).toBeNull();
    expect(getAuthSession().message).toMatch(/expired/);
    await expect(getCurrentUser()).rejects.toMatchObject({ status: 401 });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('also checks expiry at request time after the clock advances', async () => {
    vi.useFakeTimers();
    setAuthSession(loginData());
    vi.setSystemTime(Date.now() + 13 * 60 * 60 * 1000);
    await expect(getCurrentUser()).rejects.toMatchObject({ status: 401 });
    expect(getAuthSession().user).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each([
    { token: '' }, { token_type: 'Basic' }, { user: null },
    { expires_at: 'invalid' }, { expires_at: '2000-01-01T00:00:00Z' },
  ])('rejects malformed login responses: %j', async (overrides) => {
    fetch.mockResolvedValueOnce(jsonResponse({ data: loginData(overrides) }));
    await expect(login('owner@example.com', 'test-only-password')).rejects.toThrow(/invalid login response/);
    expect(getAuthToken()).toBeNull();
  });

  it('exposes validation and throttling details without authenticating', async () => {
    const errors = { email: ['The email field is required.'] };
    fetch.mockResolvedValueOnce(jsonResponse({ message: 'Invalid data.', errors }, 422));
    await expect(login('', '')).rejects.toMatchObject({ status: 422, errors });
    fetch.mockResolvedValueOnce(jsonResponse({ message: 'Too many attempts.' }, 429, { 'Retry-After': '45' }));
    await expect(login('owner@example.com', 'wrong')).rejects.toMatchObject({ status: 429, retryAfter: '45' });
    expect(getAuthToken()).toBeNull();
  });

  it('provides helpful network errors', async () => {
    fetch.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await expect(login('owner@example.com', 'test-only-password')).rejects.toMatchObject({ status: 0, message: expect.stringContaining('connection') });
  });

  it('rejects a non-JSON successful response', async () => {
    setAuthSession(loginData());
    fetch.mockResolvedValueOnce(new Response('<html>Proxy error</html>'));
    await expect(apiRequest('products')).rejects.toThrow(/invalid response/);
  });
});

describe('logout', () => {
  it.each([200, 401])('clears the session after server status %i', async (status) => {
    setAuthSession(loginData());
    fetch.mockResolvedValueOnce(jsonResponse({ message: 'Logged out.' }, status));
    await logout();
    expect(fetch.mock.calls[0][0]).toBe('/api/logout');
    expect(fetch.mock.calls[0][1].method).toBe('POST');
    expect(fetch.mock.calls[0][1].headers.get('Authorization')).toBe('Bearer 1|test-only-secret');
    expect(getAuthToken()).toBeNull();
    expect(getAuthSession()).toEqual({ user: null, expiresAt: null, message: null });
  });

  it('clears local state and explains unconfirmed revocation when offline', async () => {
    setAuthSession(loginData());
    fetch.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await logout();
    expect(getAuthToken()).toBeNull();
    expect(getAuthSession().message).toMatch(/server could not confirm logout/);
  });

  it('does not clear a later login when an earlier logout finishes', async () => {
    setAuthSession(loginData());
    let resolveRequest;
    fetch.mockReturnValueOnce(new Promise((resolve) => { resolveRequest = resolve; }));
    const pending = logout();
    setAuthSession(loginData({ token: '2|new-secret' }));
    resolveRequest(jsonResponse({ message: 'Logged out.' }));
    await pending;
    expect(getAuthToken()).toBe('2|new-secret');
  });
});

it('shares pending reads while allowing each consumer to cancel independently', async () => {
  setAuthSession(loginData());
  const controller = new AbortController();
  const request = Promise.withResolvers();
  fetch.mockReturnValueOnce(request.promise);
  const first = getProducts(1, controller.signal);
  const second = getProducts(1);
  controller.abort();
  request.resolve(jsonResponse({ data: [1] }));
  await expect(first).rejects.toMatchObject({ name: 'AbortError' });
  expect(await second).toEqual({ data: [1] });
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(fetch.mock.calls[0][1].signal.aborted).toBe(false);
});

it('invalidates reads overlapping a sale without evicting settings', async () => {
  setAuthSession(loginData());
  const sale = Promise.withResolvers();
  fetch.mockResolvedValueOnce(jsonResponse({ data: { theme: 'light' } }))
    .mockReturnValueOnce(sale.promise)
    .mockResolvedValueOnce(jsonResponse({ data: ['old'] }))
    .mockResolvedValueOnce(jsonResponse({ data: ['new'] }));
  await getSettings();
  const saving = createSale({});
  await getProducts();
  sale.resolve(jsonResponse({ data: { id: 1 } }));
  await saving;
  expect(await getProducts()).toEqual({ data: ['new'] });
  expect(await getSettings()).toEqual({ theme: 'light' });
  expect(fetch).toHaveBeenCalledTimes(4);
});

it('reuses purchasing lists but always retrieves current order details', async () => {
  setAuthSession(loginData());
  fetch.mockImplementation(async () => jsonResponse({ data: [] }));
  for (let i = 0; i < 2; i++) {
    await readPurchasing('purchase-orders?page=1', undefined, true);
    await readPurchasing('purchase-orders/1');
  }
  expect(fetch).toHaveBeenCalledTimes(3);
});

it('requests a fresh report when explicitly generated', async () => {
  setAuthSession(loginData());
  fetch.mockImplementation(async () => jsonResponse({ data: [] }));
  await getSalesPerformance();
  await getSalesPerformance('30d', undefined, true);
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(fetch.mock.calls[1][1].headers.get('Cache-Control')).toBe('no-cache');
});
