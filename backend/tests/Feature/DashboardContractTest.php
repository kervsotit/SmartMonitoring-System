<?php

namespace Tests\Feature;

use App\Models\User;
use App\Models\Product;
use App\Models\Sale;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Tests\TestCase;

class DashboardContractTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();

        $this->actingAs(User::factory()->create(), 'sanctum');
    }

    public function test_summary_returns_the_expected_fields(): void
    {
        Product::factory()->create(['is_active' => true]);
        Product::factory()->create(['is_active' => false]);

        Sale::create([
            'reference' => 'TXN-000001',
            'total' => 100,
            'status' => 'completed',
        ]);

        Sale::create([
            'reference' => 'TXN-000002',
            'total' => 900,
            'status' => 'voided',
        ]);

        $this->getJson('/api/dashboard/summary?period=30d')
            ->assertOk()
            ->assertJsonStructure([
                'data' => [
                    'period',
                    'total_sales',
                    'total_orders',
                    'total_products',
                    'average_sales',
                ],
            ])
            ->assertJsonPath('data.period', '30d')
            ->assertJsonPath('data.total_sales', '100.00')
            ->assertJsonPath('data.total_orders', 1)
            ->assertJsonPath('data.total_products', 1)
            ->assertJsonPath('data.average_sales', '100.00');
    }

    public function test_chart_returns_complete_daily_series(): void
    {
        $response = $this->getJson(
            '/api/dashboard/sales-performance?period=7d'
        )->assertOk();

        $response->assertJsonPath('data.period', '7d');

        $current = $response->json('data.current_period');
        $previous = $response->json('data.previous_period');

        // Seven days means seven data points in each series.
        $this->assertCount(7, $current);
        $this->assertCount(7, $previous);

        // Each point must provide a date and revenue.
        foreach ([$current, $previous] as $series) {
            foreach ($series as $point) {
                $this->assertArrayHasKey('date', $point);
                $this->assertArrayHasKey('revenue', $point);
                $this->assertMatchesRegularExpression(
                    '/^\d{4}-\d{2}-\d{2}$/',
                    $point['date']
                );
            }
        }
    }

    public function test_invalid_period_is_rejected(): void
    {
        $this->getJson('/api/dashboard/summary?period=1d')
            ->assertUnprocessable()
            ->assertJsonValidationErrors(['period']);
    }

    public function test_empty_dashboard_returns_zero_summary(): void
    {
        $this->getJson('/api/dashboard/summary')
            ->assertOk()
            ->assertJsonPath('data.period', '30d')
            ->assertJsonPath('data.total_sales', '0.00')
            ->assertJsonPath('data.total_orders', 0)
            ->assertJsonPath('data.total_products', 0)
            ->assertJsonPath('data.average_sales', '0.00');
    }

    public function test_top_products_ignores_voided_transactions(): void
    {
        $product = Product::factory()->create([
            'name' => 'Coffee Beans',
        ]);

        $sale = Sale::create([
            'reference' => 'TXN-000001',
            'total' => 20,
            'status' => 'completed',
        ]);

        $sale->items()->create([
            'product_id' => $product->id,
            'quantity' => 2,
            'unit_price' => 10,
            'line_total' => 20,
        ]);

        $voidedSale = Sale::create([
            'reference' => 'TXN-000002',
            'total' => 1000,
            'status' => 'voided',
        ]);

        $voidedSale->items()->create([
            'product_id' => $product->id,
            'quantity' => 100,
            'unit_price' => 10,
            'line_total' => 1000,
        ]);

        $this->getJson('/api/dashboard/top-products?period=30d')
            ->assertOk()
            ->assertJsonPath('data.products.0.product', 'Coffee Beans')
            ->assertJsonPath('data.products.0.units_sold', 2)
            ->assertJsonPath('data.products.0.revenue', '20.00');
    }
}
