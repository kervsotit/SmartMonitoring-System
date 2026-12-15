# Laravel database exposure hardening

## Scope and approval

The application uses Sanctum and connects directly to PostgreSQL through the Supabase
session pooler. React does not need a Supabase API key or access to the Data API.
This change does not modify authentication, credentials, `.env`, or connection settings.

**The migration is prepared, not deployed to shared Supabase. Obtain explicit approval
before running it there or changing Dashboard settings.** Local disposable tests are
separate from deployment. Never run `migrate:fresh`, seeders, or this PostgreSQL test
suite against shared infrastructure.

Migration: `2026_11_02_000000_harden_laravel_database_access.php`.

It protects only these ordinary tables in `public` and their owned `public` sequences:

- `users`, `password_reset_tokens`, `sessions`, `personal_access_tokens`
- `products`, `sales`, `sale_items`
- `cache`, `cache_locks`, `jobs`, `job_batches`, `failed_jobs`, `migrations`

It removes all table, column and owned-sequence privileges from `PUBLIC`, `anon`,
and `authenticated` (if those named roles exist). Revoking `PUBLIC` is necessary
because every role inherits its grants. It enables RLS and installs
`smartsales_block_data_api`, a **restrictive**, always-false policy limited to the
existing `anon`/`authenticated` roles. No permissive policy is created. Other existing
policies are retained. RLS does not protect `TRUNCATE` or sequence access, so grants
must also be revoked. The migration refuses inherited access it cannot safely remove.

No changes are made to `auth`, `storage`, `realtime`, extensions, role memberships,
schema grants, views, functions, or existing unrelated `public` tables. `service_role`
grants are intentionally unchanged; a privileged API key remains privileged. Keep it
server-side and disable the unused Data API. Views and security-definer RPCs can provide
alternate access paths and need separate review if added.

For the **executing creator role only**, future table/sequence grants in `public` are
revoked from the same public roles. This affects all future objects of those types
created by that role in `public`, including non-Laravel objects. Other creators,
including `supabase_admin`, and function/global defaults are untouched. Unsafe global
or inherited defaults cause an atomic failure instead of a global change. Dashboard
defaults and future migration reviews remain necessary; RLS is not automatically
enabled on future tables by this migration.

## Why Laravel keeps working

The audited deployment uses `postgres` for both migrations and requests; it owns all
13 tables and has `BYPASSRLS`. The migration preserves ownership, owner permissions,
and any pre-existing FORCE RLS setting. It does **not** enable FORCE RLS. An ordinary
non-bypass table owner also retains access when FORCE RLS is off.

Before deployment, confirm the actual web/queue runtime role matches the migration
role. The migration requires ownership of every listed table and refuses FORCE RLS
for a non-bypass executor. It cannot discover a different web server's credentials.
If runtime uses a different non-owner/non-bypass role, stop and separately review its
table/sequence grants and role-specific RLS policies before deploying. Do not fix a
runtime outage with `TO PUBLIC USING (true)` or public API grants. Sanctum does not
populate Supabase's `auth.uid()`.

A dedicated least-privilege runtime role is a separate follow-up. This migration
does not create users, change passwords, or grant new bypass privileges.

SQLite and other non-PostgreSQL drivers perform no security SQL in `up()` or `down()`.
The SQLite no-op preserves tests; it is not evidence that PostgreSQL is protected.

## Manual Supabase Dashboard settings

After confirming no other project consumer needs the endpoints:

1. Open **Integrations > Data API > Overview** and turn **Enable Data API** off.
   This disables the auto-generated REST API without disabling the PostgreSQL
   session-pooler connection. Verify GraphQL exposure separately if it is enabled.
2. In **Data API > Settings**, turn **Automatically expose new tables** off. Review
   creator defaults with the verification script; this UI setting alone may leave
   SQL-only privileges and function execution defaults intact.
3. If the Data API must remain enabled for another consumer, remove `public` from
   **Exposed schemas**, exposing only a separately reviewed API schema. Do not expose
   these Laravel tables through views or RPC wrappers. Do not edit managed schemas.
4. Review Security Advisor and project access logs. A clean advisor result alone is
   not proof of denied access. The previous audit's HTTP 503/PGRST002 was a schema-cache
   error, not an authorization success or denial.

## Exact deployment procedure (after approval)

Use a staging clone first. Use the existing approved secret injection mechanism;
never paste connection passwords into shell history or commit backups containing data.

1. Confirm `DB_CONNECTION=pgsql`, the intended project, and the session-pooler
   endpoint/port (`5432`) in the deployment environment. Inspect effective cached
   configuration without printing secrets. Confirm runtime and migration roles as
   described above; all 13 tables must already exist in `public`.
2. Capture current table/column/sequence ACLs, policies, RLS flags, ownership and
   creator defaults in an access-controlled schema-only backup using `pg_dump
   --schema-only --schema=public --file=<secure-backup-path>` through your approved
   connection configuration. Do not use `--no-acl`. Record Dashboard settings.
   Keep this backup outside Git; it is for targeted recovery, not wholesale restore.
3. Run `database/sql/verify_laravel_database_access.sql` in the SQL Editor and save
   its metadata-only output securely. Also review public views/functions for alternate
   paths. This script is read-only and can be run before approval to inspect state.
4. Schedule a short maintenance window (ALTER TABLE needs locks); pause application
   traffic and workers. Configure a deployment-session lock timeout if required by
   operations. Do not change the shared database's global timeout settings.
5. From `backend`, inspect pending migrations, then execute **only this migration**:

   ```powershell
   php artisan migrate:status
   php artisan migrate --path=database/migrations/2026_11_02_000000_harden_laravel_database_access.php --force
   ```

   The PostgreSQL SQL block is atomic and Laravel also wraps PostgreSQL migrations
   in a transaction. Any ownership/privilege/preflight failure must be investigated;
   do not bypass the checks. Do not deploy if previous required migrations are missing.
6. Run the verification SQL again. Expect exactly **26 table/role rows** on Supabase:
   `present`, `rls_enabled`, and `deny_policy_present` true; `table_access` and
   `column_access` false. All listed sequence access must be false. Check the creator's
   defaults and confirm RLS flags/ACLs on managed-schema objects remain unchanged.
7. With the actual Laravel runtime credentials, verify login, authenticated reads,
   token issuance/revocation, session persistence, cache and queue operation. In staging,
   verify product creation/update, sale and void transactions. Production mutation
   checks need separately approved disposable fixtures and cleanup.
8. Apply the approved Dashboard settings above. Verify REST/GraphQL cannot return
   Laravel data using both an anonymous key and, if already available, a Supabase Auth
   token. A Laravel Sanctum token is not a Supabase Auth token. Do not create remote
   accounts just for a read-only check. Never use `service_role` to test anonymous access.
   A 503 does not establish protection. With API access disabled/privileges revoked,
   expect explicit disabled/permission/unexposed-object behavior; writes are tested in
   the disposable database, not on production rows.
9. Resume traffic/workers only after runtime verification passes.

## Tests

The normal test suite forces SQLite `:memory:` even if shell variables point to
PostgreSQL, and refuses cached Laravel configuration. It verifies hashing, token
expiry, secret-free user responses, guest mutation denial, and the SQLite migration
no-op, alongside existing business/API tests.

```powershell
cd backend
php vendor/bin/phpunit --no-progress
```

The separate PostgreSQL suite does not bootstrap Laravel or load `.env`. It connects
only to `127.0.0.1`, requires database name `smartsales_security_test`, and refuses
nonempty public tables or existing Supabase role/schema names. Use a **disposable
local PostgreSQL 17 cluster**, never a tunnel to a shared database. It needs a local
superuser to construct role/schema fixtures. Every test rolls back its transaction.

After starting that isolated cluster on port 55432 and creating its empty database:

```powershell
# Use the local PostgreSQL binaries; credentials belong in an approved local mechanism.
createdb -h 127.0.0.1 -p 55432 -U postgres smartsales_security_test
$env:SMARTSALES_PG_SECURITY_TESTS = '1'
$env:SMARTSALES_PG_TEST_PORT = '55432'
php vendor/bin/phpunit -c phpunit.postgres.xml --no-progress
Remove-Item Env:SMARTSALES_PG_SECURITY_TESTS
Remove-Item Env:SMARTSALES_PG_TEST_PORT
```

Optional `SMARTSALES_PG_TEST_USER`/`SMARTSALES_PG_TEST_PASSWORD` are local-test-only;
the suite never reads `DB_*`. Stop the disposable cluster after testing. Without
the opt-in variable the PostgreSQL suite skips rather than touching any database.

Verified locally on November 2, 2026:

- SQLite: 45 tests, 288 assertions passed, including a run with deliberately conflicting
  inherited `DB_CONNECTION`, `DB_DATABASE` and `DB_URL` shell values.
- Disposable PostgreSQL 17.11: 6 tests, 125 assertions passed. The real Laravel table
  migrations were used as fixtures; the hardening and read-only verification SQL both ran.
- PostgreSQL checks include column/table/sequence revocation, read/write denial on
  sensitive tables, restrictive RLS after accidental re-grants, owner access without
  BYPASSRLS, unchanged managed-schema sentinels, future-object defaults, and atomic
  failure on inherited access, ownership drift and unsafe global defaults.
- PHP syntax, Pint formatting and Git whitespace checks passed.
- Shared Supabase was not migrated; these results do not certify its post-deployment state.

## Rollback and recovery

- **Application rollback:** deploy the previous application version while retaining
  this migration record and database protections. Existing direct owner access is
  preserved. Do not run blanket `migrate:rollback`, `migrate:reset`, or `migrate:fresh`.
- **Failed deployment:** the hardening block rolls back on failure; verify ACLs/RLS
  against the pre-deployment snapshot and resolve the error before retrying. Check
  migration status before assuming it completed.
- **Successful PostgreSQL migration:** `down()` deliberately throws before changing
  anything. Automatically restoring broad grants/RLS-off would recreate the exposure.
  SQLite rollback remains a no-op so local test resets work normally.
- **Runtime outage:** keep the Data API disabled and traffic paused. First confirm
  runtime role/ownership and schema/search path. Prefer a reviewed forward fix that
  grants only the intended server role its required access, including an explicit
  server-role RLS policy if it is not the owner/bypass role.
- **Exceptional database reversal requires explicit approval:** use the pre-deployment
  backup to prepare a targeted transaction restoring only the changed application
  table/column/sequence ACLs, RLS flags, the previous `smartsales_block_data_api` policy
  (or remove it if previously absent), and the executing creator's public table/sequence
  defaults. Do not replay the whole schema dump or invent `GRANT ALL` restoration.
  Review and test that transaction in staging, keep the Data API disabled, then execute
  it once and rerun verification/runtime checks. Preserve the audit/migration history
  through a new corrective migration. Re-enabling public exposure requires a separate
  decision; reverting application code does not require it.

## References

- [Supabase Data API security](https://supabase.com/docs/guides/api/securing-your-api)
- [Supabase PostgreSQL connections](https://supabase.com/docs/guides/database/connecting-to-postgres)
- [PostgreSQL RLS](https://www.postgresql.org/docs/17/ddl-rowsecurity.html)
- [PostgreSQL REVOKE](https://www.postgresql.org/docs/17/sql-revoke.html)
- [PostgreSQL restrictive policies](https://www.postgresql.org/docs/17/sql-createpolicy.html)
