<?php

namespace Tests\Feature;

use App\Http\Controllers\Api\DashboardController;
use App\Http\Controllers\Api\ProductController;
use App\Http\Controllers\Api\SaleController;
use Illuminate\Contracts\Console\Kernel;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use PHPUnit\Framework\TestCase;

/** Opt-in smoke test: existing configured PostgreSQL data, read-only transaction, no fixtures. */
class PaginationReadTest extends TestCase
{
    public function test_configured_postgres_executes_bounded_collection_queries(): void
    {
        if (getenv('SMARTSALES_PG_PAGINATION_READ_TESTS') !== '1') {
            $this->markTestSkipped('Run this test alone without phpunit.xml to check the configured PostgreSQL database read-only.');
        }

        $app = require dirname(__DIR__, 2).'/bootstrap/app.php';
        $app->make(Kernel::class)->bootstrap();
        $database = DB::connection();
        $this->assertSame('pgsql', $database->getDriverName());

        try {
            $database->beginTransaction();
            $database->statement('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
            $database->statement('SET LOCAL statement_timeout = 10000');
            foreach ([ProductController::class, SaleController::class, DashboardController::class] as $controller) {
                $method = $controller === DashboardController::class ? 'recentSales' : 'index';
                $ids = [];
                foreach ([1, 2] as $number) {
                    $request = Request::create('/api/collection', 'GET', ['page' => $number, 'limit' => 1]);
                    $app->instance('request', $request);
                    $result = $app->make($controller)->{$method}($request)->getData(true);
                    $this->assertTrue($result['success']);
                    $this->assertLessThanOrEqual(1, count($result['data']));
                    $this->assertSame($number, $result['pagination']['currentPage']);
                    $this->assertSame(1, $result['pagination']['pageSize']);
                    $ids = array_merge($ids, array_column($result['data'], 'id'));
                }
                $this->assertSame($ids, array_values(array_unique($ids)));
            }
            $request = Request::create('/api/dashboard/sales-by-category', 'GET');
            $app->instance('request', $request);
            $result = $app->make(DashboardController::class)->salesByCategory($request)->getData(true);
            $this->assertLessThanOrEqual(10, count($result['data']['categories']));
        } catch (\Throwable $exception) {
            $reason = 'database connection or query failure';
            foreach (['could not translate host name', 'could not find driver', 'Connection refused', 'timeout expired', 'password authentication failed', 'Permission denied'] as $knownReason) {
                if (str_contains($exception->getMessage(), $knownReason)) {
                    $reason = $knownReason;
                    break;
                }
            }
            $this->fail('Read-only PostgreSQL verification failed: '.$reason.' ('.$exception->getCode().')');
        } finally {
            if ($database->transactionLevel() > 0) {
                $database->rollBack();
            }
            $database->disconnect();
            $app->flush();
            restore_error_handler();
            restore_exception_handler();
        }
    }
}
