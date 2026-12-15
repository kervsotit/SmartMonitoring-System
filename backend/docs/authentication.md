# SmartSales authentication

SmartSales uses Laravel Sanctum personal access tokens. The existing React/Vite
development proxy forwards `/api` to `http://127.0.0.1:8000`, so React can use
relative API URLs. This flow does not require cookies, `credentials: 'include'`,
or a request to `/sanctum/csrf-cookie`. Stateful SPA middleware is not enabled.
Use HTTPS when deployed, and never put bearer tokens in URLs or logs.

## Create a development user

`DatabaseSeeder` deliberately creates no accounts. User factories with fixed
passwords are test fixtures only. There is no public registration endpoint.

Before running any migrations or creating an account, configure `backend/.env`
to use a database you own exclusively for local development. Do not use the
production/shared database. A separate local SQLite database is one option:

```dotenv
APP_ENV=local
DB_CONNECTION=sqlite
DB_DATABASE=C:/absolute/path/to/your/local-smartsales.sqlite
DB_URL=
```

Create the empty SQLite file at that path first. Check that shell environment
variables do not override these settings. From `backend`, clear any old local
configuration cache with `php artisan config:clear`. Only after verifying the
connection points to your local database, run `php artisan migrate` if needed,
then:

```sh
php artisan smartsales:create-user
```

The command displays the resolved connection, host, and database and requires
confirmation that this is your local development database before querying it.
It refuses environments other than `local` and refuses `--no-interaction`.
The environment label alone does not prove a database is local: check the
displayed target, including any connection URL or tunnel you have configured.

Enter your name, email, and a unique password at the prompts. The password and
confirmation are hidden; there is no password argument, option, environment
variable, or visible-input fallback. Use an interactive terminal that supports
hidden input. Passwords must have at least 12 characters and at most 72 UTF-8
bytes (the bcrypt limit). The model hashes the password before storage.
Duplicate emails are rejected; existing accounts are never overwritten.

Removing the default seed does not remove accounts already seeded elsewhere.
Any existing `test@example.com` account needs a separate authorized review;
this change does not modify existing shared data.

## React request and response contract

Send `Accept: application/json` on every request and `Content-Type:
application/json` when sending JSON. API authentication and validation errors
also return JSON when `Accept` is omitted.

`POST /api/login` accepts:

```json
{"email":"your-email@example.com","password":"<entered password>"}
```

A successful login returns HTTP 200:

```json
{
  "data": {
    "token": "<id>|<secret>",
    "token_type": "Bearer",
    "expires_at": "<ISO 8601 timestamp with timezone>",
    "user": {
      "id": 1,
      "name": "Your name",
      "email": "your-email@example.com"
    }
  }
}
```

Read `body.data.token`, including the entire `id|secret` string. Tokens expire
12 hours after login. Each login creates a separate token. The database stores
only its hash; the plaintext is returned once. Successful login and user
responses use `Cache-Control: no-store`.

For every protected request, including logout, send:

```http
Accept: application/json
Authorization: Bearer <entire data.token value>
```

`GET /api/user` returns HTTP 200 with the user object **at the top level**, with
`id`, `name`, `email`, `email_verified_at`, `created_at`, and `updated_at`. It has
no `data` wrapper and does not expose `password`, `remember_token`, or tokens.

`POST /api/logout` returns HTTP 200:

```json
{"message":"Logged out successfully."}
```

Logout deletes only the current bearer token. Other devices/tokens remain
valid. Reusing a revoked token, including for another logout request, returns
401. An expired token also returns 401 even if its database row has not been
pruned. Sanctum's global `expiration` stays `null`: the explicit token
`expires_at` is the 12-hour limit. Changing the global limit would also require
reviewing the expiry advertised by login.

Error handling:

- **401 on login:** `{"message":"The provided credentials are incorrect."}`
  for both unknown emails and incorrect passwords.
- **401 on protected routes:** `{"message":"Unauthenticated."}` for absent,
  invalid, expired, or revoked bearer tokens. Clear React's authentication
  state and require login again.
- **422:** `{"message":"...","errors":{"email":["..."],"password":["..."]}}`.
  Only invalid fields appear in `errors`; display these next to the form fields.
- **429:** login is limited to five requests per minute per client IP. Respect
  the `Retry-After` response header before allowing another attempt.

Minimal React-compatible requests (keep the token in application memory):

```js
const response = await fetch('/api/login', {
  method: 'POST',
  headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
  body: JSON.stringify({ email, password }),
});
const body = await response.json();
if (!response.ok) {
  // Pass body.errors and body.message to the login form; handle 429 separately.
  throw new Error(body.message);
}
const { token, user, expires_at } = body.data;

const headers = {
  Accept: 'application/json',
  Authorization: `Bearer ${token}`,
};
const profileResponse = await fetch('/api/user', { headers });
// A 401 requires clearing auth state. On success this is the unwrapped user.
if (!profileResponse.ok) throw new Error('Please sign in again.');
const profile = await profileResponse.json();

const logoutResponse = await fetch('/api/logout', { method: 'POST', headers });
if (logoutResponse.ok || logoutResponse.status === 401) {
  // Clear token and user from React state.
} else {
  // Show a retryable error: server-side revocation has not been confirmed.
}
```

An in-memory token is lost on a page reload, so the user signs in again. If
persistent login is needed later, choose and review its storage/session design
explicitly; the current API remains a bearer-token contract. For a separately
hosted React frontend, configure CORS for that origin and allow the
`Authorization` and `Content-Type` headers. The included Vite proxy avoids
cross-origin requests during local development.

## Verification

From `backend`:

```sh
php artisan test --compact --filter='AuthApiTest|CreateUserCommandTest|DatabaseSecurityTest'
php artisan test --compact
```

The regular PHPUnit configuration forces SQLite `:memory:`. `Tests\TestCase`
refuses cached configuration or a non-memory database before test migrations
run. These commands do not run the separate PostgreSQL integration suite.
The command tests also use SQLite `:memory:`; they do not create real users.
