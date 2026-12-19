<?php

namespace Tests\Feature;

use App\Http\DashboardCache;
use App\Models\Product;
use App\Models\Sale;
use App\Models\User;
use Illuminate\Foundation\Testing\DatabaseMigrations;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Str;
use PHPUnit\Framework\Attributes\DataProvider;
use RuntimeException;
use Tests\TestCase;

class DashboardCacheTest extends TestCase
{
    use DatabaseMigrations;

    protected function setUp(): void
    {
        parent::setUp();

        $this->travelTo(now()->setDate(2026, 11, 9)->setTime(12, 0));
        $this->actingAs(User::factory()->create(), 'sanctum');
    }

    public function test_late_dashboard_results_cannot_restore_pre_commit_totals(): void
    {
        $key = DashboardCache::key('summary', 30, now()->toDateString());
        DashboardCache::invalidate();
        Cache::put($key, ['total_orders' => 123], 60);

        $this->getJson('/api/dashboard/summary')->assertOk()->assertJsonPath('data.total_orders', 0);
    }

    public function test_generating_reports_replaces_cached_results(): void
    {
        $sale = $this->makeSale(Product::factory()->create());
        foreach (['sales-performance', 'top-products'] as $endpoint) {
            $url = "/api/dashboard/{$endpoint}";
            $first = $this->getJson($url)->assertOk()->json();
            $sale->increment('total', 20);
            $sale->items()->increment('line_total', 20);
            $this->getJson($url)->assertExactJson($first);
            $fresh = $this->getJson($url, ['Cache-Control' => 'no-cache'])->assertOk()->json();
            $this->assertNotSame($first, $fresh);
            $this->getJson($url)->assertExactJson($fresh);
        }
    }

    public static function endpoints(): array
    {
        return [
            'summary' => ['summary'],
            'sales performance' => ['sales-performance'],
            'categories' => ['sales-by-category'],
            'top products' => ['top-products'],
            'product performance' => ['product-performance'],
            'baseline forecast' => ['forecast'],
        ];
    }

    public static function periodEndpoints(): array
    {
        return array_diff_key(self::endpoints(), ['baseline forecast' => true]);
    }

    #[DataProvider('endpoints')]
    public function test_reuses_computed_data_until_sixty_seconds_then_recomputes(string $endpoint): void
    {
        $product = Product::factory()->create();
        $sale = $this->makeSale($product);
        $url = "/api/dashboard/{$endpoint}";
        $first = $this->getJson($url)->assertOk()->json();

        $this->assertCachedData($first['data'], Cache::get(DashboardCache::key($endpoint, 30, '2026-11-09')));
        $sale->update(['total' => '20.00']);
        $sale->items()->update(['line_total' => '20.00']);

        $this->travel(59)->seconds();
        DB::enableQueryLog();
        $this->getJson($url)->assertOk()->assertExactJson($first);
        $this->assertSame([], DB::getQueryLog());

        $this->travel(1)->seconds();
        $fresh = $this->getJson($url)->assertOk()->json();
        $this->assertNotEmpty(DB::getQueryLog());
        $this->assertNotSame($first, $fresh);
    }

    #[DataProvider('periodEndpoints')]
    public function test_periods_have_distinct_entries_and_default_reuses_thirty_days(string $endpoint): void
    {
        $this->makeSale(Product::factory()->create());
        DB::enableQueryLog();

        foreach (['7d', '30d', '90d'] as $period) {
            DB::flushQueryLog();
            $response = $this->getJson("/api/dashboard/{$endpoint}?period={$period}")
                ->assertOk()->assertJsonPath('data.period', $period)->json();
            $this->assertNotEmpty(DB::getQueryLog());

            DB::flushQueryLog();
            $this->getJson("/api/dashboard/{$endpoint}?period={$period}")
                ->assertOk()->assertExactJson($response);
            $this->assertSame([], DB::getQueryLog());
        }

        $this->getJson("/api/dashboard/{$endpoint}")->assertOk()->assertJsonPath('data.period', '30d');
        $this->assertSame([], DB::getQueryLog());

        $this->getJson("/api/dashboard/{$endpoint}?period=1d")
            ->assertUnprocessable()->assertJsonValidationErrors('period');
        $this->getJson("/api/dashboard/{$endpoint}")->assertOk()->assertJsonPath('data.period', '30d');
    }

    #[DataProvider('endpoints')]
    public function test_application_midnight_uses_a_new_entry_before_ttl_expires(string $endpoint): void
    {
        config(['app.timezone' => 'Asia/Manila']);
        $originalTimezone = date_default_timezone_get();
        date_default_timezone_set('Asia/Manila');
        try {
            $this->travelTo(now()->setDate(2026, 11, 9)->setTime(23, 59, 50));
            $this->getJson("/api/dashboard/{$endpoint}")->assertOk();
            $this->travel(10)->seconds();

            DB::enableQueryLog();
            $this->getJson("/api/dashboard/{$endpoint}")->assertOk();

            $this->assertNotEmpty(DB::getQueryLog());
            $this->assertTrue(Cache::has(DashboardCache::key($endpoint, 30, '2026-11-09')));
            $this->assertTrue(Cache::has(DashboardCache::key($endpoint, 30, '2026-11-10')));
        } finally {
            date_default_timezone_set($originalTimezone);
        }
    }

    public function test_cached_dashboard_still_requires_authentication(): void
    {
        $this->warmDashboard();
        auth()->forgetGuards();

        foreach (self::endpoints() as [$endpoint]) {
            $this->getJson("/api/dashboard/{$endpoint}")->assertUnauthorized();
        }
    }

    #[DataProvider('endpoints')]
    public function test_computation_errors_return_500_without_being_cached(string $endpoint): void
    {
        $failNextQuery = true;
        DB::connection()->beforeExecuting(function () use (&$failNextQuery): void {
            if ($failNextQuery) {
                $failNextQuery = false;
                throw new RuntimeException('Simulated dashboard query failure.');
            }
        });

        $this->getJson("/api/dashboard/{$endpoint}")->assertInternalServerError();
        $this->assertFalse(Cache::has(DashboardCache::key($endpoint, 30, '2026-11-09')));
        $this->getJson("/api/dashboard/{$endpoint}")->assertOk();
    }

    public static function productMutations(): array
    {
        return ['creation' => ['POST'], 'update' => ['PUT'], 'deactivation' => ['DELETE']];
    }

    #[DataProvider('productMutations')]
    public function test_product_mutations_invalidate_all_dashboard_periods(string $method): void
    {
        $product = Product::factory()->create(['name' => 'Original', 'category' => 'Original category']);
        $this->makeSale($product);
        $keys = $this->warmDashboard();
        Cache::put('unrelated', 'keep', 60);

        $url = $method === 'POST' ? '/api/products' : "/api/products/{$product->id}";
        $response = $this->json($method, $url, [
            'sku' => 'CACHE-TEST', 'name' => 'Changed', 'category' => 'Changed category',
            'price' => '10.00', 'stock_quantity' => 10,
        ])->assertSuccessful();

        $this->assertDashboardInvalidated($keys);
        $this->assertSame('keep', Cache::get('unrelated'));
        $this->assertDatabaseHas('products', [
            'id' => $response->json('data.id'),
            'is_active' => $method !== 'DELETE',
            'name' => $method === 'DELETE' ? 'Original' : 'Changed',
        ]);
        $this->getJson('/api/dashboard/summary')->assertOk()
            ->assertJsonPath('data.total_products', match ($method) {
                'POST' => 2, 'DELETE' => 0, default => 1,
            });
        if ($method === 'PUT') {
            $this->getJson('/api/dashboard/top-products')->assertOk()->assertJsonPath('data.products.0.product', 'Changed');
            $this->getJson('/api/dashboard/product-performance')->assertOk()->assertJsonPath('data.products.0.category', 'Changed category');
            $this->getJson('/api/dashboard/sales-by-category')->assertOk()->assertJsonPath('data.categories.0.category', 'Changed category');
        }
    }

    public static function saleMutations(): array
    {
        return ['creation' => [false], 'void' => [true]];
    }

    #[DataProvider('saleMutations')]
    public function test_sale_mutations_invalidate_only_after_outer_transaction_commits(bool $void): void
    {
        $product = Product::factory()->create(['price' => '10.00', 'stock_quantity' => 10]);
        $sale = $void ? $this->makeSale($product) : null;
        $keys = $this->warmDashboard();
        DB::beginTransaction();

        $response = $this->postJson($void ? "/api/sales/{$sale->id}/void" : '/api/sales', [
            'items' => [['product_id' => $product->id, 'quantity' => 1]],
        ])->assertSuccessful();

        foreach ($keys as $key) {
            $this->assertTrue(Cache::has($key), $key);
        }
        DB::commit();

        $this->assertDashboardInvalidated($keys);
        $this->assertDatabaseHas('sales', [
            'id' => $response->json('data.id'), 'status' => $void ? 'voided' : 'completed',
        ]);
        $this->assertSame($void ? 11 : 9, $product->fresh()->stock_quantity);
        $this->getJson('/api/dashboard/summary')->assertOk()->assertJsonPath('data.total_sales', $void ? '0.00' : '10.00');
        $this->getJson('/api/dashboard/forecast')->assertOk()->assertJsonPath('data.forecasted_sales', '0.00');
    }

    #[DataProvider('saleMutations')]
    public function test_rolled_back_sale_mutations_preserve_dashboard_cache(bool $void): void
    {
        $product = Product::factory()->create(['price' => '10.00', 'stock_quantity' => 10]);
        $sale = $void ? $this->makeSale($product) : null;
        $keys = $this->warmDashboard();
        DB::beginTransaction();

        $this->postJson($void ? "/api/sales/{$sale->id}/void" : '/api/sales', [
            'items' => [['product_id' => $product->id, 'quantity' => 1]],
        ])->assertSuccessful();
        DB::rollBack();
        DB::transaction(fn () => null);

        foreach ($keys as $key) {
            $this->assertTrue(Cache::has($key), $key);
        }
        $this->assertDatabaseCount('sales', $void ? 1 : 0);
        $this->assertSame(10, $product->fresh()->stock_quantity);
        if ($void) {
            $this->assertSame('completed', $sale->fresh()->status);
        }
    }

    public function test_failed_mutations_return_422_without_invalidating_dashboard_cache(): void
    {
        $product = Product::factory()->create(['stock_quantity' => 0]);
        $sale = $this->makeSale($product);
        $sale->update(['status' => 'voided']);
        $keys = $this->warmDashboard();

        $this->postJson('/api/products', [])->assertUnprocessable();
        $this->putJson("/api/products/{$product->id}", ['price' => -1])->assertUnprocessable();
        $this->postJson('/api/sales', ['items' => [['product_id' => $product->id, 'quantity' => 1]]])
            ->assertUnprocessable();
        $this->postJson("/api/sales/{$sale->id}/void")->assertUnprocessable();

        foreach ($keys as $key) {
            $this->assertTrue(Cache::has($key), $key);
        }
        $this->assertDatabaseCount('products', 1);
        $this->assertDatabaseCount('sales', 1);
        $this->assertSame(0, $product->fresh()->stock_quantity);
    }

    public function test_file_store_round_trips_plain_data_and_invalidates_without_tags(): void
    {
        $path = storage_path('framework/cache/dashboard-test-'.Str::uuid());
        config(['cache.default' => 'file', 'cache.stores.file.path' => $path]);
        $product = Product::factory()->create();
        $this->makeSale($product);

        try {
            $keys = $this->warmDashboard();
            DB::enableQueryLog();
            $this->warmDashboard();
            $this->assertSame([], DB::getQueryLog());

            $this->putJson("/api/products/{$product->id}", ['name' => 'Updated'])->assertOk();
            $this->assertDashboardInvalidated($keys);
        } finally {
            $this->assertStringStartsWith(realpath(storage_path('framework/cache')).DIRECTORY_SEPARATOR, realpath($path));
            File::deleteDirectory($path);
        }
    }

    public function test_listings_remain_uncached(): void
    {
        $product = Product::factory()->create(['name' => 'Original']);
        $sale = $this->makeSale($product);
        foreach (['/api/products', '/api/sales', '/api/dashboard/recent-sales'] as $url) {
            $this->getJson($url)->assertOk();
        }

        $product->update(['name' => 'Updated']);
        $sale->update(['total' => '25.00']);

        $this->getJson('/api/products')->assertOk()->assertJsonPath('data.0.name', 'Updated');
        $this->getJson('/api/sales')->assertOk()->assertJsonPath('data.0.total', '25.00');
        $this->getJson('/api/dashboard/recent-sales')->assertOk()->assertJsonPath('data.0.total', '25.00');
    }

    private function makeSale(Product $product): Sale
    {
        $sale = Sale::create(['reference' => (string) Str::uuid(), 'total' => '10.00', 'status' => 'completed']);
        $sale->created_at = now()->subDay();
        $sale->save();
        $sale->items()->create(['product_id' => $product->id, 'quantity' => 1, 'unit_price' => '10.00', 'line_total' => '10.00']);

        return $sale;
    }

    private function warmDashboard(): array
    {
        $keys = [];
        foreach (self::endpoints() as [$endpoint]) {
            foreach ($endpoint === 'forecast' ? [30] : [7, 30, 90] as $days) {
                $response = $this->getJson("/api/dashboard/{$endpoint}?period={$days}d")->assertOk();
                $key = DashboardCache::key($endpoint, $days, now()->toDateString());
                $this->assertCachedData($response->json('data'), Cache::get($key));
                $keys[] = $key;
            }
        }

        return $keys;
    }

    private function assertCachedData(array $expected, mixed $cached): void
    {
        $this->assertIsArray($cached);
        array_walk_recursive($cached, function (mixed $value): void {
            $this->assertFalse(is_object($value));
        });
        $this->assertSame($expected, json_decode(json_encode($cached), true));
    }

    private function assertDashboardInvalidated(array $keys): void
    {
        foreach ($keys as $key) {
            $this->assertFalse(Cache::has($key), $key);
        }
    }
}
