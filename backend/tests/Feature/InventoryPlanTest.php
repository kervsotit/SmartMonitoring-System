<?php

namespace Tests\Feature;

use App\Models\Product;
use App\Models\Sale;
use App\Models\User;
use Illuminate\Foundation\Testing\DatabaseMigrations;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

class InventoryPlanTest extends TestCase
{
    use DatabaseMigrations;

    private const URL = '/api/products?include_inventory=1&include_metrics=0';

    private function record(Product $product, int $daysAgo, int $quantity, string $status = 'completed'): Sale
    {
        $sale = Sale::create(['reference' => fake()->unique()->numerify('TXN-########'), 'total' => $quantity, 'status' => $status]);
        $sale->forceFill(['created_at' => now()->subDays($daysAgo)->startOfDay()])->save();
        $sale->items()->create(['product_id' => $product->id, 'quantity' => $quantity, 'unit_price' => 1, 'line_total' => $quantity]);

        return $sale;
    }

    public function test_inventory_requires_authentication_and_an_explicit_boolean_flag(): void
    {
        $this->getJson(self::URL)->assertUnauthorized();
        $this->actingAs(User::factory()->create(), 'sanctum');
        Product::factory()->create();
        $this->getJson('/api/products?include_inventory=maybe')->assertUnprocessable()->assertJsonValidationErrors('include_inventory');
        $this->getJson('/api/products')->assertOk()->assertJsonMissingPath('data.0.inventory');
    }

    public function test_only_completed_sales_in_the_last_thirty_full_days_count(): void
    {
        $this->freezeTime();
        $this->actingAs(User::factory()->create(), 'sanctum');
        $product = Product::factory()->create(['created_at' => now()->subDays(60), 'stock_quantity' => 4]);
        $this->record($product, 30, 10);
        $this->record($product, 1, 12);
        $this->record($product, 31, 100);
        $this->record($product, 0, 100);
        $this->record($product, 5, 100, 'voided');
        $this->record($product, 5, 100, 'pending');

        $this->getJson(self::URL)->assertOk()
            ->assertJsonPath('data.0.inventory.history_days', 30)
            ->assertJsonPath('data.0.inventory.units_sold', 22)
            ->assertJsonPath('data.0.inventory.daily_units', 0.73)
            ->assertJsonPath('data.0.inventory.days_left', 5.5)
            ->assertJsonPath('data.0.inventory.target_days', 14)
            ->assertJsonPath('data.0.inventory.suggested_units', 7);
        $this->assertSame(4, $product->fresh()->stock_quantity);
    }

    public function test_alerts_include_active_low_and_empty_stock_even_without_a_reliable_estimate(): void
    {
        $this->freezeTime();
        $this->actingAs(User::factory()->create(), 'sanctum');
        $empty = Product::factory()->create(['stock_quantity' => 0]);
        $low = Product::factory()->create(['stock_quantity' => 5, 'reorder_level' => 5, 'created_at' => now()->subDays(40)]);
        $this->record($low, 2, 10);
        $this->record($low, 2, 5);
        Product::factory()->inactive()->create(['stock_quantity' => 0]);
        Product::factory()->create(['stock_quantity' => 6]);
        $url = self::URL.'&stock=reorder&sort=stock_quantity&limit=1';
        $this->getJson($url)->assertOk()->assertJsonPath('summary.total', 2)
            ->assertJsonPath('summary.low_stock', 1)->assertJsonPath('summary.out_of_stock', 1)
            ->assertJsonPath('data.0.id', $empty->id)->assertJsonPath('data.0.inventory.suggested_units', null);
        $this->getJson($url.'&page=2')->assertJsonPath('data.0.id', $low->id)
            ->assertJsonPath('data.0.inventory.days_left', null)->assertJsonPath('data.0.inventory.suggested_units', null);
    }

    public function test_short_history_and_changes_after_cache_invalidation(): void
    {
        $this->freezeTime();
        $this->actingAs(User::factory()->create(), 'sanctum');
        $product = Product::factory()->create(['created_at' => now()->subDays(7), 'stock_quantity' => 0]);
        $this->record($product, 7, 80);
        $this->record($product, 5, 4);
        $this->record($product, 1, 3);
        $this->getJson(self::URL)->assertJsonPath('data.0.inventory.history_days', 6)
            ->assertJsonPath('data.0.inventory.suggested_units', null);

        $this->travel(1)->days();
        $this->getJson(self::URL)->assertJsonPath('data.0.inventory.history_days', 7)
            ->assertJsonPath('data.0.inventory.units_sold', 7)
            ->assertJsonPath('data.0.inventory.days_left', 0)
            ->assertJsonPath('data.0.inventory.suggested_units', 14);
        $product->update(['stock_quantity' => 20]);
        $this->getJson(self::URL)->assertJsonPath('data.0.inventory.suggested_units', 0);
    }

    public function test_committed_sale_updates_refresh_plans_and_rollback_preserves_cached_stock(): void
    {
        $this->freezeTime();
        $this->actingAs(User::factory()->create(), 'sanctum');
        $product = Product::factory()->create(['created_at' => now()->subDays(31), 'stock_quantity' => 2]);
        $this->record($product, 4, 12);
        $sale = $this->record($product, 1, 18);
        $this->getJson(self::URL)->assertJsonPath('data.0.inventory.suggested_units', 12);

        DB::beginTransaction();
        $product->update(['stock_quantity' => 20]);
        $this->getJson(self::URL)->assertJsonPath('data.0.stock_quantity', 2);
        DB::rollBack();
        DB::enableQueryLog();
        $this->getJson(self::URL)->assertJsonPath('data.0.stock_quantity', 2);
        $this->assertSame([], DB::getQueryLog());
        DB::disableQueryLog();

        DB::transaction(fn () => $sale->update(['status' => 'voided']));
        $this->getJson(self::URL)->assertJsonPath('data.0.inventory.units_sold', 12)
            ->assertJsonPath('data.0.inventory.suggested_units', null);
    }
}
