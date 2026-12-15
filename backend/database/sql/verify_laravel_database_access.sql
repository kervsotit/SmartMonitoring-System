-- Read-only. Run before and after deployment using an administrative SQL connection.
-- No application rows or credentials are selected.
WITH managed(name) AS (VALUES
    ('users'), ('password_reset_tokens'), ('sessions'), ('personal_access_tokens'),
    ('products'), ('sales'), ('sale_items'), ('cache'), ('cache_locks'),
    ('jobs'), ('job_batches'), ('failed_jobs'), ('migrations')
)
SELECT m.name AS table_name, c.oid IS NOT NULL AS present,
    pg_get_userbyid(c.relowner) AS owner,
    c.relrowsecurity AS rls_enabled, c.relforcerowsecurity AS force_rls,
    r.rolname AS api_role,
    has_table_privilege(r.oid, c.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER'
        || CASE WHEN current_setting('server_version_num')::integer >= 170000 THEN ',MAINTAIN' ELSE '' END) AS table_access,
    has_any_column_privilege(r.oid, c.oid, 'SELECT,INSERT,UPDATE,REFERENCES') AS column_access,
    EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = c.oid
        AND p.polname = 'smartsales_block_data_api' AND NOT p.polpermissive
        AND r.oid = ANY(p.polroles)
        AND pg_get_expr(p.polqual, p.polrelid) = 'false'
        AND pg_get_expr(p.polwithcheck, p.polrelid) = 'false') AS deny_policy_present
FROM managed m
LEFT JOIN pg_class c ON c.relnamespace = 'public'::regnamespace AND c.relname = m.name AND c.relkind = 'r'
CROSS JOIN pg_roles r
WHERE r.rolname IN ('anon', 'authenticated')
ORDER BY m.name, r.rolname;
-- Expected on Supabase: 26 rows; present/rls_enabled/deny_policy_present true;
-- table_access/column_access false. Existing force_rls is preserved, not enabled.

WITH managed(name) AS (VALUES
    ('users'), ('password_reset_tokens'), ('sessions'), ('personal_access_tokens'),
    ('products'), ('sales'), ('sale_items'), ('cache'), ('cache_locks'),
    ('jobs'), ('job_batches'), ('failed_jobs'), ('migrations')
)
SELECT s.relname AS sequence_name, r.rolname AS api_role,
    has_sequence_privilege(r.oid, s.oid, 'USAGE,SELECT,UPDATE') AS sequence_access
FROM pg_class s
JOIN pg_depend d ON d.classid = 'pg_class'::regclass AND d.objid = s.oid
JOIN pg_class t ON d.refclassid = 'pg_class'::regclass AND d.refobjid = t.oid
JOIN managed m ON m.name = t.relname
CROSS JOIN pg_roles r
WHERE s.relkind = 'S' AND s.relnamespace = 'public'::regnamespace
    AND t.relnamespace = 'public'::regnamespace AND d.deptype IN ('a', 'i')
    AND r.rolname IN ('anon', 'authenticated')
ORDER BY s.relname, r.rolname;
-- Expected: sequence_access false in every row.

SELECT current_user AS connected_role, rolbypassrls, rolsuper
FROM pg_roles WHERE rolname = current_user;

SELECT pg_get_userbyid(d.defaclrole) AS creator, n.nspname AS schema,
    d.defaclobjtype AS object_type, d.defaclacl::text AS default_acl
FROM pg_default_acl d LEFT JOIN pg_namespace n ON n.oid = d.defaclnamespace
WHERE d.defaclnamespace = 0 OR n.nspname = 'public'
ORDER BY creator, schema, object_type;
-- Review every creator; this migration changes only its executing role's
-- public table/sequence defaults. Other creators and function defaults remain unchanged.
