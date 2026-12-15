# Server-side pagination

## Architecture and scope

React calls the Laravel API using a Sanctum bearer token. Laravel connects directly
to Supabase PostgreSQL through the configured database connection/session pooler.
There is no Supabase JavaScript client in this application. The database security
migration is designed to deny public Data API access to Laravel tables; this work
does not change its deployment status or permissions.

Pagination therefore uses Eloquent's database-side `LIMIT`, `OFFSET`, `COUNT` and
`ORDER BY`, preserving the existing access path. It does **not** introduce
`supabase-js`, PostgREST requests, service-role keys, or public database access.
This is the SQL equivalent of the requested inclusive Supabase `.range(from, to)`:

```text
from = (page - 1) * limit
to   = from + limit - 1
SQL: LIMIT limit OFFSET from
```

References: [Laravel pagination](https://laravel.com/docs/13.x/pagination),
[Supabase range](https://supabase.com/docs/reference/javascript/range), and
[Supabase select/count](https://supabase.com/docs/reference/javascript/select).

The audit found that products and sales already had fixed ten-row backend pages.
Products.jsx and Cashier.jsx defeated them by sequentially fetching every page,
including after checkout. These loops are removed. Sale reads already applied
search/category/date filters before pagination; this behavior remains intact.

Relevant relationships are `sales.id -> sale_items.sale_id` and
`products.id -> sale_items.product_id`. Product YTD totals include completed sales
only. Sale responses keep their existing items and product relationships.
Products have SKU, name, category, price, stock/reorder levels, active status and
timestamps; sales have reference, total, payment method, status, timestamps and
void details. No schema changes were needed.

## Collection endpoint inventory

| Endpoint/function | Behavior |
| --- | --- |
| `GET /api/products` | Validated pagination, server search/filter/sort, filtered stock summary, optional YTD metrics. |
| `GET /api/sales` | Validated pagination; existing search/category/date filters and relationships; status and sorting added. |
| `GET /api/dashboard/recent-sales` | Now supports pagination; default first ten records and original row shape retained. |
| `GET /api/dashboard/sales-by-category` | SQL aggregate chart: nine highest-revenue categories plus a combined remainder, at most ten chart points. Full-period revenue remains the denominator. |
| `GET /api/dashboard/top-products` | Existing SQL top-five ranking retained. |
| `GET /api/dashboard/product-performance` | Existing SQL top-five ranking retained. |
| `GET /api/dashboard/sales-performance`, `dailyRevenue()` | Existing SQL daily aggregates: 7, 30 or 90 points per series. No raw sale collection is loaded. |
| `GET /api/dashboard/darts-forecast` | Existing bounded 90-day daily aggregate history; bounded forecast horizon. |
| `GET /api/dashboard/summary`, `/forecast` | Scalar SQL aggregates, not record listings. |
| Product/sale detail, create, update, void, settings, user/auth endpoints | Single-resource responses; existing CRUD/auth behavior retained. |
| Sale creation's locked product query; sale void's items | Scoped to requested products or a single sale, required for atomic stock operations; not paginated. |

Charts remain aggregate contracts because paging a time series or independently
computing category percentages on each page would misrepresent the chart.
Category consumers still read `data.categories`; beyond nine categories they now
see `Other categories (combined)` instead of an unbounded set of chart slices.

## Request contract

All three paginated endpoints require the existing bearer authentication.

| Parameter | Rules/default |
| --- | --- |
| `page` | Integer 1–2147483647; default 1. Upper bound prevents integer overflow. |
| `limit` | Integer 1–100; default 10. Invalid values are rejected, not silently clamped. |

Products additionally accept:

- `search`: case-insensitive name/SKU substring, up to 120 characters.
- `category`: case-insensitive exact category, up to 100 characters.
- `is_active`: `1` or `0`.
- `stock`: `in`, `low`, `out`; these filters include active products only.
- `sort`: `id`, `name` (default), `sku`, `price`, `stock_quantity`, `created_at`.
- `direction`: `asc` (default) or `desc`.
- `include_metrics`: `1` (default) or `0`; cashier uses `0` to omit YTD subqueries.

Sales additionally accept existing `search`, `category`, `from`, `to` (dates in
`YYYY-MM-DD`), plus `status=completed|voided`,
`sort=id|created_at|reference|total`, and `direction=asc|desc`.
The default is `id desc`. Existing sale category matching remains case-sensitive.
Search uses bound LIKE parameters; `%` and `_` retain SQL wildcard meaning.
Sort columns and directions are allowlisted. Unique ID tie-breakers make record
order deterministic when other sort values match. Recent sales use timestamp
descending, then ID descending.

Examples (paths relative to the configured backend):

```http
GET /api/products?page=2&limit=25&search=coffee&category=Beverages&sort=price&direction=asc
GET /api/products?page=1&limit=10&is_active=1&include_metrics=0
GET /api/products?page=1&limit=10&stock=low
GET /api/sales?page=2&limit=10&status=completed&from=2026-11-01&to=2026-11-07&sort=total&direction=desc
GET /api/dashboard/recent-sales?page=2&limit=10
Authorization: Bearer <existing-sanctum-token>
Accept: application/json
```

## Response and error contract

Every paginated endpoint adds `success` and `pagination`. Existing Laravel
`current_page`, `per_page`, `total`, `last_page`, `from`, `to`, links and URLs remain
for compatibility. Generated links preserve filters. Example empty products page:

```json
{
  "success": true,
  "data": [],
  "pagination": {
    "currentPage": 1,
    "pageSize": 10,
    "totalRecords": 0,
    "totalPages": 0,
    "hasNextPage": false,
    "hasPreviousPage": false
  },
  "summary": { "total": 0, "low_stock": 0, "in_stock": 0, "out_of_stock": 0 },
  "current_page": 1,
  "per_page": 10,
  "total": 0,
  "last_page": 1,
  "from": null,
  "to": null
}
```

URL/link fields are omitted from this example. For 23 matching records with
`page=2&limit=10`, data contains ten rows and pagination is:

```json
{
  "currentPage": 2,
  "pageSize": 10,
  "totalRecords": 23,
  "totalPages": 3,
  "hasNextPage": true,
  "hasPreviousPage": true
}
```

Counts reflect all matching records, before offset/limit. Product stock summaries
use the same filters and cover all matching records, not just the visible page.
One conditional aggregate supplies both the total and stock counts, so there is
no separate duplicate count query. Inactive products count toward `summary.total`
unless filtered out, but do not count as in/low/out of stock.

- Missing page/limit: defaults apply.
- Empty, non-integer, negative, zero or oversized pagination values: HTTP 422 with
  Laravel's existing `message` and field-specific `errors` response.
- Empty results or a page beyond the last page: HTTP 200, `data: []`, real totals,
  requested page retained, `hasNextPage: false`. `hasPreviousPage` is true if page > 1.
- No matching records: standardized `totalPages: 0`; legacy `last_page: 1` remains
  unchanged. The UI displays page 1 of 1 with disabled navigation.
- Missing/invalid authentication: existing HTTP 401 behavior.
- Database query errors on API GET requests: HTTP 500,
  `{"success":false,"message":"Unable to retrieve records. Please try again later."}`.
  Internal errors remain server-side; SQL and credentials are not returned.

## React integration

Products and Cashier already use the new controls. They load one page per settled
navigation/filter change, debounce requests by 250 ms, cancel obsolete requests,
and reset to page 1 when search or filters change. Products also resets on sort or
page-size changes and refetches the first page after creation. Cashier retains
the cart across page changes and refreshes only its visible page after checkout.
Sales.jsx keeps working with the retained Laravel metadata and already resets
its page when filters change.

```js
const controller = new AbortController();
const result = await getProducts({
  page: 1, limit: 10, search: "coffee", sort: "name", direction: "asc"
}, controller.signal);
setItems(result.data);
setPagination(result.pagination);
// In effect cleanup: controller.abort(). Never loop through last_page.
```

`getProducts(2, signal)` remains compatible. `getSales(filters, signal)` also
preserves the full envelope. Both use the existing authenticated API helper.
The legacy `gotProducts()` and dashboard `getRecentSales()` still return only
the first page's `data` for existing consumers. For a new recent-sales pager, call
`apiRequest('dashboard/recent-sales?page=2&limit=10', { unwrapData: false, signal })`.
Boolean product filters are serialized as `1`/`0` by `getProducts`.

Render `Pagination` with `{ pagination, loading, onPageChange }`. On a filter
change, update the filter and page together; do not fetch once for the old page
and again for page 1. Replace displayed rows rather than appending pages.

## Changed files

Modified:

- `backend/app/Http/Controllers/Api/ProductController.php`
- `backend/app/Http/Controllers/Api/SaleController.php`
- `backend/app/Http/Controllers/Api/DashboardController.php`
- `backend/bootstrap/app.php`
- `src/services/api.js`
- `src/services/api.test.js`
- `src/pages/Products.jsx`
- `src/pages/Cashier.jsx`
- `src/index.css`

Added:

- `backend/app/Http/Pagination.php`
- `backend/tests/Feature/PaginationApiTest.php`
- `backend/tests/Feature/PaginationReadTest.php`
- `src/components/ui/Pagination.jsx`
- `src/pages/Pagination.test.jsx`
- `backend/docs/pagination.md`

## Verification and deployment

No migrations, new dependencies, credentials, environment changes or Supabase
Dashboard changes are required. Deploy backend and frontend together because
the updated catalog UI consumes the new pagination and summary fields.

```powershell
# From backend; SQLite fixtures only:
php artisan test --compact
php vendor/bin/pint --dirty --format agent

# From repository root:
npm.cmd test
npm.cmd run build
npm.cmd run lint
```

The PostgreSQL smoke test is opt-in and skipped in the normal SQLite suite.
It uses existing records inside a read-only, repeatable-read transaction with
a ten-second statement timeout, rolls back, creates no users or fixtures, and
does not expose records or connection strings in its output. Run alone from backend:

```powershell
$env:SMARTSALES_PG_PAGINATION_READ_TESTS = '1'
php vendor/bin/phpunit --no-configuration --bootstrap vendor/autoload.php tests/Feature/PaginationReadTest.php
Remove-Item Env:SMARTSALES_PG_PAGINATION_READ_TESTS
```

The implementation was verified with the SQLite regression suite and the real
configured PostgreSQL read-only smoke test. Tests cover bounded queries, stable
navigation with duplicate sort values, filtered counts, relationships, YTD/void
rules, validation, empty/out-of-range pages, auth, safe database errors, chart
totals, frontend page resets, creation refresh, cart persistence and checkout refresh.

Verification results on 2026-11-07:

- Backend suite: 127 passed, 664 assertions; the opt-in PostgreSQL test is skipped
  in this normal run (128 tests discovered).
- Real configured PostgreSQL smoke test: 1 passed, 36 assertions, no writes.
- Modified frontend test files: 26 passed (API helper and pagination UI tests).
- Production build: passed; Vite reports the existing large-bundle warning.
- Full frontend suite: 44 passed, 1 failed in the unchanged Login.test.jsx
  redirect test. It expects zero fetch calls after navigating to the dashboard,
  which issues its normal dashboard requests.
- Full lint: not clean. The existing ESLint configuration flags JSX-only imports
  as unused throughout the app, including the new Pagination imports; it also
  reports existing memoization errors in Forecasting.jsx and Reports.jsx.
- Pint and `git diff --check`: passed.

The missing locally installed `recharts` package was restored with the other
already-declared npm dependencies to run the build. Neither package.json nor
package-lock.json was changed. No lint or authentication-test rules were relaxed.

## Performance considerations

Only the requested parent records are transferred. Exact counts and aggregates
still scan matching rows in the database; they do not load those rows into PHP.
Deep offsets can become slower; cursor pagination is a possible future change
if production measurements justify a different API contract.

Offset pagination is stable for an unchanged dataset. Concurrent inserts,
deletes or edits to sorting/filter values can shift rows between requests.
Count and page queries in ordinary requests can also observe concurrent writes;
the metadata is not a cross-request snapshot.

Sale items remain complete for the selected sales to preserve the existing
response contract. Extremely large individual transactions can therefore still
have large nested payloads. Product columns and sale relationship fields are
retained for compatibility; recent sales selects only the columns it needs.

Leading-wildcard LIKE searches may scan rows. Before adding indexes, inspect
production EXPLAIN plans for name/ID sorting, sale timestamps/status, sale-item
foreign keys, and search predicates. No speculative indexes or table changes
were made. Existing top-five reports and daily-series endpoints remain bounded.
