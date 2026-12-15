export function loginData(overrides = {}) {
  return {
    token: '1|test-only-secret',
    token_type: 'Bearer',
    expires_at: new Date(Date.now() + 12 * 60 * 60 * 1000).toISOString(),
    user: { id: 1, name: 'Store Owner', email: 'owner@example.com' },
    ...overrides,
  };
}

export function jsonResponse(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}
