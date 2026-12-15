import { useSyncExternalStore } from 'react';
import { getAuthSession, subscribeToAuth } from '../services/auth.js';
import { login, logout } from '../services/api.js';

export function useAuth() {
  const session = useSyncExternalStore(subscribeToAuth, getAuthSession);
  return { ...session, login, logout };
}
