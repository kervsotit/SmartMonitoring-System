// This store lives only in this tab's memory. Reloading requires a new login.
let token = null;
let expiryTimer;
let session = { user: null, expiresAt: null, message: null };
const listeners = new Set();

export function subscribeToAuth(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getAuthSession() {
  return session;
}

export function clearAuthSession(message = null, expectedToken = token) {
  // A response from an older session must not sign out a newer login.
  if (expectedToken !== token) return;
  clearTimeout(expiryTimer);
  token = null;
  session = { user: null, expiresAt: null, message };
  listeners.forEach((listener) => listener());
}

export function expireAuthSession() {
  if (token && Date.now() >= session.expiresAt) {
    clearAuthSession('Your session has expired. Please sign in again.');
  }
}

export function updateAuthUser(user) {
  if (!session.user || user?.id !== session.user.id) return;
  session = { ...session, user: { ...session.user, ...user } };
  listeners.forEach((listener) => listener());
}
export function getAuthToken() {
  expireAuthSession();
  return token;
}

export function setAuthSession(data) {
  const expiresAt = Date.parse(data?.expires_at);
  if (
    typeof data?.token !== 'string' || !data.token ||
    data.token_type !== 'Bearer' || !data.user?.id ||
    !Number.isFinite(expiresAt) || expiresAt <= Date.now()
  ) {
    throw new Error('The server returned an invalid login response. Please try again.');
  }

  clearTimeout(expiryTimer);
  token = data.token;
  session = { user: data.user, expiresAt, message: null };

  const checkExpiration = () => {
    expireAuthSession();
    if (token === data.token) {
      expiryTimer = setTimeout(checkExpiration, Math.min(expiresAt - Date.now(), 2147483647));
    }
  };
  checkExpiration();
  listeners.forEach((listener) => listener());
}
