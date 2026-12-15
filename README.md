# SmartSales

React frontend with a Laravel Sanctum API. Authentication uses the backend's
existing bearer-token contract. See [the backend authentication guide](backend/docs/authentication.md)
for response formats and safe local account creation.

## Run locally

1. Configure `backend/.env` for your own local development database. Do not use
   a production/shared database for development account creation or migrations.
   Follow the backend guide to initialize it, then run from `backend`:

   ```sh
   php artisan smartsales:create-user
   php artisan serve --host=127.0.0.1 --port=8000
   ```

   The account command prompts for a hidden password and confirmation. It
   refuses non-local environments and asks you to verify the database target.

2. In a second terminal, from the repository root:

   ```sh
   npm ci
   npm run dev
   ```

3. Open the URL Vite prints (normally `http://localhost:5173`). The default API
   base is `/api`; Vite proxies it to Laravel on port 8000. If a root `.env`
   already sets `VITE_API_BASE_URL`, that overrides the default. Set it to `/api`
   to use the proxy, and restart Vite after changing it. `.env.example` contains
   the setting. Never put passwords or tokens in `VITE_*` variables; these
   values are public frontend configuration.

4. In another terminal, start the Darts forecast service from the repository
   root. The first two commands install its Python dependencies into an isolated
   environment; the last command starts the service on `127.0.0.1:8010`:

   ```powershell
   python -m venv forecast_service/.venv
   forecast_service/.venv/Scripts/python.exe -m pip install -r forecast_service/requirements.txt
   powershell -ExecutionPolicy Bypass -File .\forecast_service\start.ps1
   ```

   The launcher reads `DARTS_FORECAST_API_KEY` from `backend/.env` and passes it
   to the Python service as `FORECAST_API_KEY`, so both sides use the same key.
   Set that key in `backend/.env` and restart the service if you change it. Keep
   this service terminal running while using Forecasting.

On Windows PowerShell, if execution policy blocks `npm.ps1`, use `npm.cmd`
with the same arguments. For a separately hosted production API, set
`VITE_API_BASE_URL` to its HTTPS URL ending in `/api`, allow the frontend origin
and `Authorization` header in Laravel CORS, and rebuild. The Vite development
proxy does not run in production; configure `/api` forwarding in the production
web server if using the relative default. The frontend host must also serve
`index.html` for client routes such as `/admin/sales`.

## Authentication behavior

- Login remains at `/`. A successful `POST /api/login` opens `/admin`, or the
  internal admin URL that prompted login. Every configured `/admin` route is
  guarded before its page or layout mounts. These client guards complement
  Laravel's `auth:sanctum` authorization.
- `src/services/auth.js` holds the token and session only in this tab's memory.
  `src/hooks/useAuth.js` exposes the shared session, `login`, and `logout` using
  React's `useSyncExternalStore`. The token is never persisted in localStorage,
  sessionStorage, cookies, or URLs. Reloading, closing, or opening a new tab
  requires signing in again. Reloading does not revoke the previous server
  token; online logout does.
- `src/services/api.js` attaches `Authorization: Bearer <token>` to protected
  requests and preserves existing unwrapped helper results. Use its exported
  `apiRequest` for new protected endpoints; `getCurrentUser` handles `/api/user`.
  Requests omit cookies. Login explicitly opts out of bearer authentication.
- The backend's `expires_at` drives an idle expiry timer and is checked again
  before protected requests. A protected-request 401 clears the session and
  redirects to login with an explanation. Signing in again restores the
  requested admin URL. Late responses from an older session cannot clear a new
  login or return old protected data. A 403 does not automatically sign out.
- Use **Sign out** in the admin sidebar to revoke the current token. Local
  authentication is cleared even if the network fails; the login page explains
  when server revocation could not be confirmed. That token may remain valid
  until its 12-hour expiry. Requests time out after 15 seconds by default.

An HttpOnly session cookie would require a coordinated Laravel change to
stateful Sanctum authentication, CSRF handling, and session logout. This
implementation keeps the existing compatible bearer API and uses memory-only
storage. A future persistent-login design should make that backend transition
explicitly rather than copying bearer tokens into browser storage.

## Manual login checks

1. Open `/admin/sales` while signed out. Confirm it redirects to the existing
   login design without showing the admin sidebar.
2. Submit empty fields, then an invalid email. Verify field messages appear
   and no login request is sent. Enter an incorrect password and check the
   friendly credentials error. The backend limits login to five attempts per
   minute per client IP, so wait if you receive 429.
3. Sign in with the local account. In browser Network tools, verify login
   returns `data.token`, `data.user`, and `data.expires_at`; the app should
   restore `/admin/sales`. Treat the Network panel's token as a secret.
4. Click **Sign out**. Verify `POST /api/logout` includes the Bearer header,
   returns 200, and sends you to login. Browser Back must not reveal admin
   content. Sign in again and reload: login should be required because the
   token is held only in memory. Browser storage should contain no auth token.
5. Switch browser Network tools to Offline while at login and submit valid
   fields. Verify the connection error and that the button can be retried.
   Restore connectivity. An offline logout should also clear local state and
   display the unconfirmed-revocation message.
6. For an expiry check, leave a logged-in local session open until the advertised
   expiry; it should return to login. Automated tests below cover expiry and a
   protected API 401 immediately, without waiting or modifying any database.

The dashboard and other existing placeholder business pages remain as they
were. They do not all fetch live business data yet; the authentication-aware
API helpers are ready for those integrations.

## Verification

```sh
npm test
npm run lint
npm run build
```

Vitest and React Testing Library exercise the actual route configuration,
form behavior, API contract, logout, expiry, rejected tokens, and request races.
Tests mock fetch and use an isolated `/api` base; they do not contact a database
or depend on your `.env`. `npm run test:watch` runs them during development.
