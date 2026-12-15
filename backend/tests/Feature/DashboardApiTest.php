<?php

namespace Tests\Feature;

use App\Models\User;
use App\Models\Product;
use App\Models\Sale;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Tests\TestCase;

class DashboardApiTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();

        $this->actingAs(
            User::factory()->create(),
            'sanctum'
        );
    }

    // Create a sale for testing, optionally using an older date.
    private function makeSale(
        string $reference,
        string $total,
        ?Carbon $createdAt = null,
        string $status = 'completed'
    ): Sale {
        $sale = Sale::create([
            'reference' => $reference,
            'total' => $total,
            'status' => $status,
        ]);

        // Let us place this sale in a specific time period.
        if ($createdAt !== null) {
            $sale->created_at = $createdAt;
            $sale->updated_at = $createdAt;
            $sale->save();
        }

        return $sale->fresh();
    }

    // Add one product line to a sale.
    private function addItem(
        Sale $sale,
        Product $product,
        int $quantity,
        string $unitPrice,
        string $lineTotal
    ): void {
        $sale->items()->create([
            'product_id' => $product->id,
            'quantity' => $quantity,
            'unit_price' => $unitPrice,
            'line_total' => $lineTotal,
        ]);
    }

    public function test_summary_returns_correct_dashboard_cards(): void
    {
        // Two active products and one inactive product.
        Product::factory()->create(['is_active' => true]);
        Product::factory()->create(['is_active' => true]);
        Product::factory()->create(['is_active' => false]);

        // This sale is inside the last seven days.
        $this->makeSale(
            'TXN-000001',
            '120.00',
            now()->subDays(2)
        );

        // This sale is too old for the seven-day period.
        $this->makeSale(
            'TXN-000002',
            '700.00',
            now()->subDays(10)
        );

        // Voided sales must not count toward sales totals.
        $this->makeSale(
            'TXN-000003',
            '999.00',
            now()->subDay(),
            'voided'
        );

        $this->getJson('/api/dashboard/summary?period=7d')
            ->assertOk()
            ->assertJsonPath('data.period', '7d')
            ->assertJsonPath('data.total_sales', '120.00')
            ->assertJsonPath('data.total_orders', 1)
            ->assertJsonPath('data.total_products', 2)
            ->assertJsonPath('data.average_sales', '120.00');
    }

    public function test_sales_chart_returns_both_periods(): void
    {
        // A sale in the current seven-day period.
        $this->makeSale(
            'TXN-000001',
            '123.00',
            now()->subDays(2)
        );

        // A sale in the previous seven-day period.
        $this->makeSale(
            'TXN-000002',
            '55.00',
            now()->subDays(8)
        );

        $response = $this->getJson(
            '/api/dashboard/sales-performance?period=7d'
        )->assertOk();

        $current = collect(
            $response->json('data.current_period')
        )->keyBy('date');

        $previous = collect(
            $response->json('data.previous_period')
        )->keyBy('date');

        // Each line on the chart should contain seven daily points.
        $this->assertCount(7, $current);
        $this->assertCount(7, $previous);

        $currentDate = now()->subDays(2)->toDateString();
        $previousDate = now()->subDays(8)->toDateString();

        $this->assertSame(
            '123.00',
            $current->get($currentDate)['revenue']
        );

        $this->assertSame(
            '55.00',
            $previous->get($previousDate)['revenue']
        );
    }

    public function test_top_products_are_ranked_using_completed_sales(): void
    {
        $coffee = Product::factory()->create([
            'name' => 'Organic Coffee Beans',
        ]);

        $cheese = Product::factory()->create([
            'name' => 'Cheddar Cheese',
        ]);

        $sale = $this->makeSale(
            'TXN-000001',
            '80.00',
            now()->subDay()
        );

        $this->addItem($sale, $coffee, 5, '10.00', '50.00');
        $this->addItem($sale, $cheese, 5, '6.00', '30.00');

        // This large voided sale must not affect product rankings.
        $voidedSale = $this->makeSale(
            'TXN-000002',
            '1000.00',
            now()->subDay(),
            'voided'
        );

        $this->addItem(
            $voidedSale,
            $coffee,
            100,
            '10.00',
            '1000.00'
        );

        $this->getJson('/api/dashboard/top-products?period=30d')
            ->assertOk()
            ->assertJsonPath(
                'data.products.0.product',
                'Organic Coffee Beans'
            )
            ->assertJsonPath('data.products.0.rank', 1)
            ->assertJsonPath('data.products.0.units_sold', 5)
            ->assertJsonPath('data.products.0.revenue', '50.00')
            ->assertJsonPath(
                'data.products.1.product',
                'Cheddar Cheese'
            );
    }

    public function test_forecast_uses_completed_sales_only(): void
    {
        // Revenue from the last 30 days.
        $this->makeSale(
            'TXN-000001',
            '300.00',
            now()->subDays(10)
        );

        // Revenue from the 30 days before that.
        $this->makeSale(
            'TXN-000002',
            '200.00',
            now()->subDays(40)
        );

        // This voided sale should be ignored.
        $this->makeSale(
            'TXN-000003',
            '900.00',
            now()->subDays(5),
            'voided'
        );

        $this->getJson('/api/dashboard/forecast')
            ->assertOk()
            ->assertJsonPath('data.forecasted_sales', '300.00')
            ->assertJsonPath('data.growth_percentage', 50)
            ->assertJsonPath(
                'data.method',
                'last_30_days_revenue_baseline'
            )
            ->assertJsonPath('data.accuracy_percentage', null);
    }

    public function test_recent_sales_returns_newest_transactions_first(): void
    {
        $coffee = Product::factory()->create([
            'name' => 'Organic Coffee Beans',
        ]);

        $this->makeSale(
            'TXN-000001',
            '20.00',
            now()->subHours(2)
        );

        $newest = $this->makeSale(
            'TXN-000002',
            '30.00',
            now()->subMinutes(10)
        );

        $this->addItem($newest, $coffee, 2, '15.00', '30.00');

        $this->getJson('/api/dashboard/recent-sales')
            ->assertOk()
            ->assertJsonPath('data.0.reference', 'TXN-000002')
            ->assertJsonPath('data.0.total', '30.00')
            ->assertJsonPath('data.0.quantity', 2)
            ->assertJsonPath(
                'data.0.products.0',
                'Organic Coffee Beans'
            )
            ->assertJsonPath('data.0.status', 'completed')
            ->assertJsonPath('data.1.reference', 'TXN-000001');
    }

    public function test_invalid_dashboard_period_is_rejected(): void
    {
        $this->getJson('/api/dashboard/summary?period=1d')
            ->assertUnprocessable()
            ->assertJsonValidationErrors(['period']);
    }

    public function test_empty_dashboard_has_zero_values(): void
    {
        $this->getJson('/api/dashboard/summary')
            ->assertOk()
            ->assertJsonPath('data.total_sales', '0.00')
            ->assertJsonPath('data.total_orders', 0)
            ->assertJsonPath('data.total_products', 0)
            ->assertJsonPath('data.average_sales', '0.00');

        $this->getJson('/api/dashboard/forecast')
            ->assertOk()
            ->assertJsonPath('data.forecasted_sales', '0.00')
            ->assertJsonPath('data.growth_percentage', null);
    }
}
