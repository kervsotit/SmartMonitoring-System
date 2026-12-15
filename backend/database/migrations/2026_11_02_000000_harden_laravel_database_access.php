<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

return new class extends Migration
{
    public function up(): void
    {
        // SQLite has no PostgreSQL roles, grants, or RLS.
        if (DB::connection()->getDriverName() !== 'pgsql') {
            return;
        }

        // One atomic statement, also safe when invoked outside the migrator.
        DB::unprepared(<<<'SQL'
            DO $hardening$
            DECLARE
                table_name text;
                table_oid oid;
                table_owner oid;
                forced boolean;
                executor oid;
                bypass boolean;
                api_role record;
                column_names text;
                sequence_record record;
                grantees text := 'PUBLIC';
                policy_roles text;
                table_privileges text := 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER';
                managed_tables constant text[] := ARRAY[
                    'users', 'password_reset_tokens', 'sessions', 'personal_access_tokens',
                    'products', 'sales', 'sale_items', 'cache', 'cache_locks',
                    'jobs', 'job_batches', 'failed_jobs', 'migrations'
                ];
            BEGIN
                IF current_setting('server_version_num')::integer >= 170000 THEN
                    table_privileges := table_privileges || ',MAINTAIN';
                END IF;
                SELECT oid, rolsuper OR rolbypassrls INTO executor, bypass
                FROM pg_roles WHERE rolname = current_user;

                FOR api_role IN SELECT oid, rolname, rolsuper, rolbypassrls FROM pg_roles
                    WHERE rolname IN ('anon', 'authenticated')
                LOOP
                    IF api_role.rolsuper OR api_role.rolbypassrls OR api_role.oid = executor THEN
                        RAISE EXCEPTION 'Unsafe public API role attributes; review roles before hardening';
                    END IF;
                    grantees := grantees || ', ' || quote_ident(api_role.rolname);
                    policy_roles := concat_ws(', ', policy_roles, quote_ident(api_role.rolname));
                END LOOP;

                FOREACH table_name IN ARRAY managed_tables LOOP
                    SELECT c.oid, c.relowner, c.relforcerowsecurity
                    INTO table_oid, table_owner, forced
                    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
                    WHERE n.nspname = 'public' AND c.relname = table_name AND c.relkind = 'r';

                    IF table_oid IS NULL THEN
                        RAISE EXCEPTION 'Expected ordinary Laravel table public.% is missing', table_name;
                    END IF;
                    -- The current deployment runs migrations and requests as the same owner.
                    -- Do not silently lock out a different runtime role or remove FORCE RLS.
                    IF table_owner <> executor OR (forced AND NOT bypass) THEN
                        RAISE EXCEPTION 'Run as the Laravel table owner; review runtime RLS access for public.%', table_name;
                    END IF;

                    EXECUTE format('REVOKE ALL PRIVILEGES ON TABLE public.%I FROM %s', table_name, grantees);

                    -- Table-level REVOKE does not remove separately granted column privileges.
                    SELECT string_agg(quote_ident(attname), ', ' ORDER BY attnum)
                    INTO column_names FROM pg_attribute
                    WHERE attrelid = table_oid AND attnum > 0 AND NOT attisdropped;
                    EXECUTE format('REVOKE ALL PRIVILEGES (%s) ON TABLE public.%I FROM %s',
                        column_names, table_name, grantees);

                    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', table_name);
                    IF policy_roles IS NOT NULL THEN
                        -- A restrictive false policy cannot grant access, even if another policy allows it.
                        EXECUTE format('DROP POLICY IF EXISTS smartsales_block_data_api ON public.%I', table_name);
                        EXECUTE format(
                            'CREATE POLICY smartsales_block_data_api ON public.%I AS RESTRICTIVE FOR ALL TO %s USING (false) WITH CHECK (false)',
                            table_name, policy_roles);
                    END IF;

                    FOR sequence_record IN
                        SELECT s.oid, s.relname FROM pg_class s
                        JOIN pg_namespace n ON n.oid = s.relnamespace
                        JOIN pg_depend d ON d.classid = 'pg_class'::regclass AND d.objid = s.oid
                        WHERE s.relkind = 'S' AND n.nspname = 'public'
                            AND d.refclassid = 'pg_class'::regclass AND d.refobjid = table_oid
                            AND d.deptype IN ('a', 'i')
                    LOOP
                        EXECUTE format('REVOKE ALL PRIVILEGES ON SEQUENCE public.%I FROM %s',
                            sequence_record.relname, grantees);
                        FOR api_role IN SELECT oid, rolname FROM pg_roles WHERE rolname IN ('anon', 'authenticated') LOOP
                            IF has_sequence_privilege(api_role.oid, sequence_record.oid, 'USAGE,SELECT,UPDATE') THEN
                                RAISE EXCEPTION 'Inherited sequence access remains for %; review role memberships', api_role.rolname;
                            END IF;
                        END LOOP;
                    END LOOP;

                    FOR api_role IN SELECT oid, rolname FROM pg_roles WHERE rolname IN ('anon', 'authenticated') LOOP
                        IF has_table_privilege(api_role.oid, table_oid, table_privileges)
                            OR has_any_column_privilege(api_role.oid, table_oid, 'SELECT,INSERT,UPDATE,REFERENCES')
                            OR pg_has_role(api_role.oid, table_owner, 'MEMBER') THEN
                            RAISE EXCEPTION 'Inherited access remains for % on public.%; review role memberships', api_role.rolname, table_name;
                        END IF;
                    END LOOP;
                END LOOP;

                -- Only this creator's future objects in public. No global or managed-schema changes.
                EXECUTE format('ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA public REVOKE ALL ON TABLES FROM %s', current_user, grantees);
                EXECUTE format('ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA public REVOKE ALL ON SEQUENCES FROM %s', current_user, grantees);

                -- Schema-local revokes cannot cancel global or inherited default grants.
                IF EXISTS (
                    SELECT 1 FROM pg_default_acl d CROSS JOIN LATERAL aclexplode(d.defaclacl) a
                    WHERE d.defaclrole = executor AND d.defaclobjtype IN ('r', 'S')
                        AND d.defaclnamespace IN (0, 'public'::regnamespace::oid)
                        AND CASE WHEN a.grantee = 0 THEN true ELSE EXISTS (
                            SELECT 1 FROM pg_roles r WHERE r.rolname IN ('anon', 'authenticated')
                                AND pg_has_role(r.oid, a.grantee, 'MEMBER')
                        ) END
                ) THEN
                    RAISE EXCEPTION 'Global or inherited default grants remain; review them separately without changing managed schemas';
                END IF;
            END
            $hardening$;
            SQL);
    }

    public function down(): void
    {
        if (DB::connection()->getDriverName() === 'pgsql') {
            throw new RuntimeException(
                'Security hardening is forward-only. Keep it during application rollback; see docs/database-security.md for recovery.'
            );
        }
    }
};
