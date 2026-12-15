<?php

namespace Tests\Feature;

use App\Models\Product;
use App\Models\Sale;
use App\Models\User;
use Illuminate\Database\QueryException;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\TestCase;

class PaginationApiTest extends TestCase
{
    use RefreshDatabase;

    public static function endpoints(): array
    {
        return [['/api/products'], ['/api/sales'], ['/api/dashboard/recent-sales']];
    }

    #[DataProvider('endpoints')]
    public function test_collections_require_authentication(string $endpoint): void
    {
        $this->getJson($endpoint)->assertUnauthorized();
    }

    public static function invalidPagination(): array
    {
        $cases = [];
        foreach (self::endpoints() as [$endpoint]) {
            foreach (['page' => ['0', '-1', 'abc', '1.5', '', '2147483648'], 'limit' => ['0', '-2', 'abc', '1.5', '', '101']] as $field => $values) {
                foreach ($values as $value) {
                    $cases["{$endpoint} {$field}={$value}"] = [$endpoint, $field, $value];
                }
            }
        }

        return $cases;
    }

    #[DataProvider('invalidPagination')]
    public function test_invalid_pagination_returns_422(string $endpoint, string $field, string $value): void
    {
        $this->actingAs(User::factory()->create(), 'sanctum');
        $this->getJson("{$endpoint}?{$field}={$value}")
            ->assertUnprocessable()->assertJsonValidationErrors($field);
    }

    #[DataProvider('endpoints')]
    public function test_empty_and_out_of_range_pages_return_metadata(string $endpoint): void
    {
        $this->actingAs(User::factory()->create(), 'sanctum');
        $this->getJson($endpoint)->assertOk()->assertJsonCount(0, 'data')
            ->assertJsonPath('success', true)
            ->assertJsonPath('pagination', [
                'currentPage' => 1, 'pageSize' => 10, 'totalRecords' => 0,
                'totalPages' => 0, 'hasNextPage' => false, 'hasPreviousPage' => false,
            ]);
        $this->getJson("{$endpoint}?page=3&limit=100")->assertOk()
            ->assertJsonCount(0, 'data')->assertJsonPath('pagination.currentPage', 3)
            ->assertJsonPath('pagination.hasNextPage', false)
            ->assertJsonPath('pagination.hasPreviousPage', true);
    }

    public function test_products_are_bounded_in_sql_with_stable_pages_and_global_stock_totals(): void
    {
        $this->actingAs(User::factory()->create(), 'sanctum');
        $products = Product::factory()->count(12)->create([
            'name' => 'Same name', 'is_active' => true, 'stock_quantity' => 5, 'reorder_level' => 10,
        ]);
        DB::enableQueryLog();
        $first = $this->getJson('/api/products')->assertOk()->assertJsonCount(10, 'data')
            ->assertJsonPath('pagination.totalRecords', 12)
            ->assertJsonPath('pagination.totalPages', 2)
            ->assertJsonPath('pagination.hasNextPage', true)
            ->assertJsonPath('summary.low_stock', 12);
        $queries = collect(DB::getQueryLog())->pluck('query');
        DB::disableQueryLog();
        $this->assertCount(2, $queries);
        $this->assertStringContainsString('limit 10 offset 0', $queries->last());
        $second = $this->getJson('/api/products?page=2')->assertOk()->assertJsonCount(2, 'data')
            ->assertJsonPath('pagination.hasNextPage', false);
        $this->assertSame($products->pluck('id')->all(), array_merge(
            array_column($first->json('data'), 'id'), array_column($second->json('data'), 'id')
        ));
        $this->getJson('/api/products?page=9')->assertOk()->assertJsonCount(0, 'data')
            ->assertJsonPath('pagination.totalRecords', 12);
    }

    public function test_product_search_filters_and_sort_apply_before_pagination(): void
    {
        $this->actingAs(User::factory()->create(), 'sanctum');
        Product::factory()->create(['name' => 'Coffee cheap', 'category' => 'Drinks', 'price' => 5, 'is_active' => true]);
        $expensive = Product::factory()->create(['name' => 'Coffee premium', 'category' => 'Drinks', 'price' => 20, 'is_active' => true]);
        Product::factory()->create(['name' => 'Coffee inactive', 'category' => 'Drinks', 'price' => 100, 'is_active' => false]);
        Product::factory()->create(['name' => 'Coffee snack', 'category' => 'Snacks', 'price' => 200]);
        $this->getJson('/api/products?search=COFFEE&category=drinks&is_active=1&sort=price&direction=desc&limit=1&include_metrics=0')
            ->assertOk()->assertJsonCount(1, 'data')->assertJsonPath('data.0.id', $expensive->id)
            ->assertJsonPath('pagination.totalRecords', 2)->assertJsonPath('pagination.totalPages', 2)
            ->assertJsonMissingPath('data.0.units_ytd');
        $this->getJson('/api/products?sort=name%3Bdrop&direction=sideways')
            ->assertUnprocessable()->assertJsonValidationErrors(['sort', 'direction']);
        $this->getJson('/api/products?search=missing')->assertOk()->assertJsonPath('pagination.totalRecords', 0);
    }

    public function test_stock_filters_and_ytd_exclude_inactive_and_voided_sales(): void
    {
        $this->freezeTime();
        $this->actingAs(User::factory()->create(), 'sanctum');
        $low = Product::factory()->create(['is_active' => true, 'stock_quantity' => 2, 'reorder_level' => 3]);
        Product::factory()->create(['is_active' => false, 'stock_quantity' => 2, 'reorder_level' => 3]);
        Product::factory()->create(['is_active' => true, 'stock_quantity' => 0]);
        Product::factory()->create(['is_active' => true, 'stock_quantity' => 10, 'reorder_level' => 3]);
        $this->makeSale($low, 1);
        $this->makeSale($low, 2, 'voided');
        $response = $this->getJson('/api/products?stock=low')->assertOk()->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.id', $low->id)->assertJsonPath('summary.low_stock', 1);
        $this->assertSame(1, (int) $response->json('data.0.units_ytd'));
        $this->getJson('/api/products?stock=out')->assertOk()->assertJsonPath('pagination.totalRecords', 1);
        $this->getJson('/api/products?stock=in')->assertOk()->assertJsonPath('pagination.totalRecords', 1);
    }

    private function makeSale(Product $product, int $number, string $status = 'completed'): Sale
    {
        $sale = Sale::create(['reference' => "TXN-{$number}", 'total' => $number * 10, 'status' => $status]);
        $sale->items()->create(['product_id' => $product->id, 'quantity' => 1, 'unit_price' => $number * 10, 'line_total' => $number * 10]);

        return $sale;
    }

    public function test_sales_relationship_filters_counts_and_sort_are_paginated(): void
    {
        $this->freezeTime();
        $this->actingAs(User::factory()->create(), 'sanctum');
        $product = Product::factory()->create(['name' => 'Coffee', 'category' => 'Drinks']);
        $first = $this->makeSale($product, 1);
        $second = $this->makeSale($product, 2);
        $this->makeSale($product, 3, 'voided');
        $old = $this->makeSale($product, 4);
        $old->forceFill(['created_at' => now()->subYear()])->save();
        $query = '/api/sales?search=COFFEE&category=Drinks&status=completed&limit=1&sort=total&direction=asc&from='.now()->toDateString().'&to='.now()->toDateString();
        $this->getJson($query)->assertOk()->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.id', $first->id)->assertJsonPath('pagination.totalRecords', 2)
            ->assertJsonPath('data.0.items.0.product.id', $product->id);
        $this->getJson($query.'&page=2')->assertOk()->assertJsonPath('data.0.id', $second->id)
            ->assertJsonPath('pagination.hasNextPage', false);
        $this->getJson('/api/sales?sort=invalid&status=unknown')->assertUnprocessable()
            ->assertJsonValidationErrors(['sort', 'status']);
    }

    public function test_recent_sales_pages_keep_relationship_details_and_stable_order(): void
    {
        $this->freezeTime();
        $this->actingAs(User::factory()->create(), 'sanctum');
        $product = Product::factory()->create();
        $first = $this->makeSale($product, 1);
        $second = $this->makeSale($product, 2);
        $this->getJson('/api/dashboard/recent-sales?limit=1')->assertOk()->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.id', $second->id)->assertJsonPath('data.0.products.0', $product->name)
            ->assertJsonPath('data.0.quantity', 1)->assertJsonPath('pagination.totalRecords', 2);
        $this->getJson('/api/dashboard/recent-sales?limit=1&page=2')->assertOk()->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.id', $first->id)->assertJsonPath('pagination.hasNextPage', false);
    }

    public function test_category_chart_is_bounded_without_losing_revenue(): void
    {
        $this->freezeTime();
        $this->actingAs(User::factory()->create(), 'sanctum');
        foreach (range(1, 12) as $number) {
            $this->makeSale(Product::factory()->create(['category' => "Category {$number}"]), $number);
        }
        $categories = $this->getJson('/api/dashboard/sales-by-category')->assertOk()
            ->assertJsonCount(10, 'data.categories')->json('data.categories');
        $this->assertSame(780.0, array_sum(array_map(fn ($category) => (float) $category['revenue'], $categories)));
        $this->assertSame('Other categories (combined)', $categories[9]['category']);
        $this->assertSame('60.00', $categories[9]['revenue']);
    }

    public function test_database_errors_return_safe_json(): void
    {
        $this->actingAs(User::factory()->create(), 'sanctum');
        DB::connection()->beforeExecuting(function () {
            throw new QueryException('sqlite', 'sensitive query', [], new \RuntimeException('private credentials'));
        });
        $this->getJson('/api/products')->assertStatus(500)->assertExactJson([
            'success' => false, 'message' => 'Unable to retrieve records. Please try again later.',
        ]);
    }
}
