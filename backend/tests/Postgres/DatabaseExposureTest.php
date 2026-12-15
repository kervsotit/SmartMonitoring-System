<?php

namespace Tests\Postgres;

use Illuminate\Database\Capsule\Manager;
use Illuminate\Database\Connection;
use Illuminate\Database\QueryException;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Facade;
use Illuminate\Support\Facades\Schema;
use PHPUnit\Framework\TestCase;

/** Real PostgreSQL tests. Never loads Laravel's .env or uses its database configuration. */
class DatabaseExposureTest extends TestCase
{
    private ?Connection $database = null;

    private const TABLES = [
        'users', 'password_reset_tokens', 'sessions', 'personal_access_tokens',
        'products', 'sales', 'sale_items', 'cache', 'cache_locks',
        'jobs', 'job_batches', 'failed_jobs', 'migrations',
    ];

    protected function setUp(): void
    {
        if (getenv('SMARTSALES_PG_SECURITY_TESTS') !== '1') {
            $this->markTestSkipped('Opt in using an empty, disposable local PostgreSQL cluster. See docs/database-security.md.');
        }

        $port = getenv('SMARTSALES_PG_TEST_PORT') ?: '55432';
        if (! ctype_digit($port) || (int) $port < 1024 || (int) $port > 65535) {
            throw new \RuntimeException('Invalid isolated PostgreSQL test port.');
        }

        $manager = new Manager;
        $manager->addConnection([
            'driver' => 'pgsql',
            'host' => '127.0.0.1',
            'port' => $port,
            'database' => 'smartsales_security_test',
            'username' => getenv('SMARTSALES_PG_TEST_USER') ?: 'postgres',
            'password' => getenv('SMARTSALES_PG_TEST_PASSWORD') ?: '',
            'charset' => 'utf8',
            'prefix' => '',
            'search_path' => 'public',
            'sslmode' => 'disable',
        ]);
        Facade::setFacadeApplication($manager->getContainer());
        DB::swap($manager->getDatabaseManager());
        $this->database = $manager->getConnection();
        Schema::swap($this->database->getSchemaBuilder());

        $preflight = $this->database->selectOne(<<<'SQL'
            SELECT current_database() AS database,
                (SELECT rolsuper FROM pg_roles WHERE rolname = current_user) AS superuser,
                EXISTS (SELECT 1 FROM pg_tables WHERE schemaname = 'public') AS has_tables,
                EXISTS (SELECT 1 FROM pg_roles WHERE rolname IN ('anon', 'authenticated', 'smartsales_test_inherited')) AS has_roles,
                EXISTS (SELECT 1 FROM pg_namespace WHERE nspname IN ('auth', 'storage', 'realtime')) AS has_managed_schemas
            SQL);

        if ($preflight->database !== 'smartsales_security_test' || ! $preflight->superuser
            || $preflight->has_tables || $preflight->has_roles || $preflight->has_managed_schemas) {
            throw new \RuntimeException('Tests require an empty disposable local cluster with a superuser and no Supabase roles/schemas.');
        }

        // DDL, roles, fixtures and assertions are rolled back after every test.
        $this->database->beginTransaction();
        $this->database->unprepared('CREATE ROLE anon; CREATE ROLE authenticated;');
        foreach (glob(dirname(__DIR__, 2).'/database/migrations/*.php') as $file) {
            if (! str_ends_with($file, '_harden_laravel_database_access.php')) {
                (require $file)->up();
            }
        }
        Schema::create('migrations', function (Blueprint $table): void {
            $table->id();
            $table->string('migration');
            $table->integer('batch');
        });
        $this->database->unprepared(<<<'SQL'
            GRANT ALL ON ALL TABLES IN SCHEMA public TO anon, authenticated;
            GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO anon, authenticated;
            GRANT SELECT (email), UPDATE (password) ON public.users TO PUBLIC, anon, authenticated;
            ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated;
            ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO anon, authenticated;
            INSERT INTO public.users (name, email, password) VALUES ('Fixture', 'fixture@example.test', 'test-hash');
            CREATE POLICY existing_allow ON public.users FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);
            CREATE TABLE public.unrelated (id integer);
            CREATE SCHEMA auth;
            CREATE SCHEMA storage;
            CREATE SCHEMA realtime;
            CREATE TABLE auth.sentinel (id integer);
            CREATE TABLE storage.sentinel (id integer);
            CREATE TABLE realtime.sentinel (id integer);
            GRANT SELECT ON auth.sentinel, storage.sentinel, realtime.sentinel TO anon;
            SQL);
    }

    protected function tearDown(): void
    {
        if ($this->database !== null) {
            if ($this->database->transactionLevel() > 0) {
                $this->database->rollBack();
            }
            $this->database->disconnect();
        }
        Facade::clearResolvedInstances();
        Facade::setFacadeApplication(null);
        parent::tearDown();
    }

    public function test_public_access_is_removed_without_changing_other_objects_or_owner_access(): void
    {
        $before = $this->sentinels();
        $migration = $this->migration();
        $migration->up();
        $migration->up(); // Reapplication must not broaden access or duplicate policies.
        $this->database->unprepared(file_get_contents(dirname(__DIR__, 2).'/database/sql/verify_laravel_database_access.sql'));

        foreach (self::TABLES as $table) {
            $this->assertTrue($this->database->selectOne('SELECT relrowsecurity FROM pg_class WHERE oid = ?::regclass', ['public.'.$table])->relrowsecurity);
            foreach (['anon', 'authenticated'] as $role) {
                $access = $this->database->selectOne(<<<'SQL'
                    SELECT has_table_privilege(?, ?::regclass, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') AS table_access,
                        has_any_column_privilege(?, ?::regclass, 'SELECT,INSERT,UPDATE,REFERENCES') AS column_access
                    SQL, [$role, 'public.'.$table, $role, 'public.'.$table]);
                $this->assertFalse($access->table_access, "$role still has table access to $table");
                $this->assertFalse($access->column_access, "$role still has column access to $table");
            }
        }

        foreach (['anon', 'authenticated'] as $role) {
            foreach (['users', 'sessions', 'personal_access_tokens'] as $table) {
                foreach (["SELECT * FROM public.$table", "INSERT INTO public.$table DEFAULT VALUES", "DELETE FROM public.$table", "TRUNCATE public.$table"] as $sql) {
                    $this->assertSqlDenied("SET LOCAL ROLE $role; $sql");
                }
            }
            $this->assertSqlDenied("SET LOCAL ROLE $role; UPDATE public.users SET password = 'changed'");
            $this->assertSqlDenied("SET LOCAL ROLE $role; UPDATE public.sessions SET payload = 'changed'");
            $this->assertSqlDenied("SET LOCAL ROLE $role; UPDATE public.personal_access_tokens SET token = 'changed'");
            $this->assertSqlDenied("SET LOCAL ROLE $role; SELECT nextval('public.users_id_seq')");
        }

        $this->assertEquals($before, $this->sentinels());
        $this->database->unprepared(<<<'SQL'
            INSERT INTO public.users (name, email, password) VALUES ('Owner', 'owner@example.test', 'test-hash');
            INSERT INTO public.sessions (id, payload, last_activity) VALUES ('test-session', 'test-payload', 1);
            UPDATE public.sessions SET payload = 'updated' WHERE id = 'test-session';
            INSERT INTO public.personal_access_tokens (tokenable_type, tokenable_id, name, token)
                VALUES ('App\Models\User', 1, 'test', repeat('a', 64));
            DELETE FROM public.personal_access_tokens;
            CREATE TABLE public.future_laravel_table (id bigserial PRIMARY KEY);
            SQL);
        $this->assertSame(2, (int) $this->database->table('users')->count());
        $this->assertSame('updated', $this->database->table('sessions')->value('payload'));
        foreach (['anon', 'authenticated'] as $role) {
            $access = $this->database->selectOne(<<<'SQL'
                SELECT has_table_privilege(?, 'public.future_laravel_table', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') AS table_access,
                    has_sequence_privilege(?, 'public.future_laravel_table_id_seq', 'USAGE,SELECT,UPDATE') AS sequence_access
                SQL, [$role, $role]);
            $this->assertFalse($access->table_access);
            $this->assertFalse($access->sequence_access);
        }
        try {
            $migration->down();
            $this->fail('PostgreSQL rollback must not restore public access.');
        } catch (\RuntimeException $exception) {
            $this->assertStringContainsString('forward-only', $exception->getMessage());
        }
    }

    public function test_restrictive_rls_blocks_accidental_regrants_despite_an_existing_allow_policy(): void
    {
        $this->migration()->up();
        $this->database->unprepared('GRANT SELECT, INSERT, UPDATE, DELETE ON public.users TO anon, authenticated;');
        foreach (['anon', 'authenticated'] as $role) {
            $this->database->unprepared("SET LOCAL ROLE $role");
            $this->assertSame(0, (int) $this->database->table('users')->count());
            $this->assertSame(0, $this->database->table('users')->update(['password' => 'changed']));
            $this->assertSame(0, $this->database->table('users')->delete());
            $this->database->unprepared('RESET ROLE');
            $this->assertSqlDenied("SET LOCAL ROLE $role; INSERT INTO public.users (id, name, email, password) VALUES (999, 'blocked', 'blocked@example.test', 'blocked')");
        }
        $this->assertSame('test-hash', $this->database->table('users')->value('password'));
    }

    public function test_inherited_access_aborts_without_partially_hardening_tables(): void
    {
        $this->database->unprepared('CREATE ROLE smartsales_test_inherited; GRANT smartsales_test_inherited TO anon; GRANT SELECT ON public.sales TO smartsales_test_inherited;');
        $this->assertMigrationFails('Inherited access remains');
        $this->assertFalse($this->database->selectOne("SELECT relrowsecurity FROM pg_class WHERE oid = 'public.users'::regclass")->relrowsecurity);
        $this->assertTrue($this->database->selectOne("SELECT has_table_privilege('anon', 'public.users', 'SELECT') AS allowed")->allowed);
    }

    public function test_non_bypass_table_owner_retains_direct_access(): void
    {
        $this->database->unprepared('CREATE ROLE laravel_owner; GRANT USAGE, CREATE ON SCHEMA public TO laravel_owner;');
        foreach (self::TABLES as $table) {
            $this->database->unprepared("ALTER TABLE public.$table OWNER TO laravel_owner");
        }
        $this->database->unprepared('SET LOCAL ROLE laravel_owner');
        $this->migration()->up();
        $this->assertFalse($this->database->selectOne('SELECT rolbypassrls FROM pg_roles WHERE rolname = current_user')->rolbypassrls);
        $this->assertSame(1, (int) $this->database->table('users')->count());
        $this->database->table('sessions')->insert(['id' => 'owner-session', 'payload' => 'test', 'last_activity' => 1]);
        $this->assertSame(1, $this->database->table('sessions')->where('id', 'owner-session')->delete());
        $this->database->unprepared('RESET ROLE');
    }

    public function test_unexpected_table_owner_aborts_before_partial_changes(): void
    {
        $this->database->unprepared('CREATE ROLE laravel_owner; ALTER TABLE public.sales OWNER TO laravel_owner;');
        $this->assertMigrationFails('Run as the Laravel table owner');
        $this->assertFalse($this->database->selectOne("SELECT relrowsecurity FROM pg_class WHERE oid = 'public.users'::regclass")->relrowsecurity);
    }

    public function test_global_default_grants_abort_without_changing_managed_schema_defaults(): void
    {
        $this->database->unprepared('ALTER DEFAULT PRIVILEGES GRANT SELECT ON TABLES TO anon;');
        $before = $this->sentinels();
        $this->assertMigrationFails('Global or inherited default grants remain');
        $this->assertEquals($before, $this->sentinels());
        $this->assertFalse($this->database->selectOne("SELECT relrowsecurity FROM pg_class WHERE oid = 'public.users'::regclass")->relrowsecurity);
    }

    private function migration(): object
    {
        return require dirname(__DIR__, 2).'/database/migrations/2026_11_02_000000_harden_laravel_database_access.php';
    }

    private function sentinels(): array
    {
        return $this->database->select(<<<'SQL'
            SELECT n.nspname, c.relname, c.relacl::text, c.relrowsecurity, c.relforcerowsecurity
            FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
            WHERE n.nspname IN ('auth', 'storage', 'realtime') OR (n.nspname = 'public' AND c.relname = 'unrelated')
            ORDER BY n.nspname, c.relname
            SQL);
    }

    private function assertSqlDenied(string $sql): void
    {
        $this->database->unprepared('SAVEPOINT denied_operation');
        try {
            $this->database->unprepared($sql);
            $this->fail('Expected PostgreSQL permission/RLS denial.');
        } catch (QueryException $exception) {
            $this->assertSame('42501', $exception->errorInfo[0]);
        } finally {
            $this->database->unprepared('ROLLBACK TO SAVEPOINT denied_operation; RELEASE SAVEPOINT denied_operation;');
        }
    }

    private function assertMigrationFails(string $message): void
    {
        $this->database->unprepared('SAVEPOINT rejected_migration');
        try {
            $this->migration()->up();
            $this->fail('Expected hardening preflight failure.');
        } catch (QueryException $exception) {
            $this->assertStringContainsString($message, $exception->getMessage());
        } finally {
            $this->database->unprepared('ROLLBACK TO SAVEPOINT rejected_migration; RELEASE SAVEPOINT rejected_migration;');
        }
    }
}
