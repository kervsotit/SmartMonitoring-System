<?php

namespace Tests\Feature;

use App\Models\User;
use App\Models\Product;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class SaleApiTest extends TestCase
{
    protected function setUp(): void
    {
        parent::setUp();

        $this->actingAs(User::factory()->create(), 'sanctum');
    }

    use RefreshDatabase;

    public function test_a_sale_is_saved_with_server_calculated_totals_and_reduces_stock(): void
    {
        $coffee = Product::factory()->create(['price' => 125.50, 'stock_quantity' => 10]);
        $bread = Product::factory()->create(['price' => 40, 'stock_quantity' => 5]);

        $response = $this->postJson('/api/sales', [
            'payment_method' => 'card',
            'items' => [
                ['product_id' => $coffee->id, 'quantity' => 2],
                ['product_id' => $bread->id, 'quantity' => 1],
            ],
        ]);

        $response->assertCreated()
            ->assertJsonPath('data.total', '291.00')
            ->assertJsonPath('data.payment_method', 'card')
            ->assertJsonPath('data.status', 'completed')
            ->assertJsonCount(2, 'data.items')
            ->assertJsonPath('data.items.0.unit_price', '125.50')
            ->assertJsonPath('data.items.0.line_total', '251.00')
            ->assertJsonPath('data.items.0.product.name', $coffee->name);

        $this->assertMatchesRegularExpression('/^TXN-\d{6}$/', $response->json('data.reference'));
        $this->assertSame(8, $coffee->fresh()->stock_quantity);
        $this->assertSame(4, $bread->fresh()->stock_quantity);
        $this->assertDatabaseCount('sales', 1);
        $this->assertDatabaseCount('sale_items', 2);
    }

    public function test_payment_method_defaults_to_cash(): void
    {
        $product = Product::factory()->create(['stock_quantity' => 5]);

        $this->postJson('/api/sales', ['items' => [['product_id' => $product->id, 'quantity' => 1]]])
            ->assertCreated()
            ->assertJsonPath('data.payment_method', 'cash');
    }

    public function test_the_server_ignores_a_total_or_price_sent_by_the_browser(): void
    {
        $product = Product::factory()->create(['price' => 50, 'stock_quantity' => 5]);

        $this->postJson('/api/sales', [
            'total' => 1,
            'items' => [['product_id' => $product->id, 'quantity' => 2, 'unit_price' => 0.01]],
        ])
            ->assertCreated()
            ->assertJsonPath('data.total', '100.00')
            ->assertJsonPath('data.items.0.unit_price', '50.00');
    }

    public function test_decimal_prices_add_up_exactly(): void
    {
        $product = Product::factory()->create(['price' => 19.99, 'stock_quantity' => 10]);

        $this->postJson('/api/sales', ['items' => [['product_id' => $product->id, 'quantity' => 3]]])
            ->assertCreated()
            ->assertJsonPath('data.total', '59.97');
    }

    public function test_the_sale_keeps_the_price_from_the_moment_it_was_made(): void
    {
        $product = Product::factory()->create(['price' => 10, 'stock_quantity' => 5]);

        $this->postJson('/api/sales', ['items' => [['product_id' => $product->id, 'quantity' => 1]]])
            ->assertCreated();

        $product->update(['price' => 99]);

        $this->assertDatabaseHas('sale_items', ['product_id' => $product->id, 'unit_price' => 10]);
    }

    public function test_not_enough_stock_is_rejected_and_nothing_changes(): void
    {
        $product = Product::factory()->create(['stock_quantity' => 2]);

        $this->postJson('/api/sales', ['items' => [['product_id' => $product->id, 'quantity' => 3]]])
            ->assertUnprocessable()
            ->assertJsonValidationErrors(['items']);

        $this->assertSame(2, $product->fresh()->stock_quantity);
        $this->assertDatabaseCount('sales', 0);
        $this->assertDatabaseCount('sale_items', 0);
    }

    public function test_a_basket_is_all_or_nothing(): void
    {
        $plenty = Product::factory()->create(['stock_quantity' => 10]);
        $scarce = Product::factory()->create(['stock_quantity' => 1]);

        $this->postJson('/api/sales', [
            'items' => [
                ['product_id' => $plenty->id, 'quantity' => 4],
                ['product_id' => $scarce->id, 'quantity' => 5],
            ],
        ])->assertUnprocessable();

        $this->assertSame(10, $plenty->fresh()->stock_quantity);
        $this->assertSame(1, $scarce->fresh()->stock_quantity);
        $this->assertDatabaseCount('sales', 0);
    }

    public function test_the_same_product_listed_twice_is_added_together(): void
    {
        $product = Product::factory()->create(['stock_quantity' => 5]);

        // 3 + 3 = 6, which is more than the 5 in stock.
        $this->postJson('/api/sales', [
            'items' => [
                ['product_id' => $product->id, 'quantity' => 3],
                ['product_id' => $product->id, 'quantity' => 3],
            ]
        ])->assertUnprocessable();

        // 2 + 2 = 4 is fine, and becomes ONE line of 4.
        $this->postJson('/api/sales', [
            'items' => [
                ['product_id' => $product->id, 'quantity' => 2],
                ['product_id' => $product->id, 'quantity' => 2],
            ],
        ])
            ->assertCreated()
            ->assertJsonCount(1, 'data.items')
            ->assertJsonPath('data.items.0.quantity', 4);

        $this->assertSame(1, $product->fresh()->stock_quantity);
    }

    public function test_an_inactive_product_cannot_be_sold(): void
    {
        $product = Product::factory()->inactive()->create(['stock_quantity' => 10]);

        $this->postJson('/api/sales', ['items' => [['product_id' => $product->id, 'quantity' => 1]]])
            ->assertUnprocessable()
            ->assertJsonValidationErrors(['items']);

        $this->assertSame(10, $product->fresh()->stock_quantity);
    }

    public function test_the_basket_must_be_valid(): void
    {
        $product = Product::factory()->create(['stock_quantity' => 5]);

        $this->postJson('/api/sales', [])
            ->assertUnprocessable()->assertJsonValidationErrors(['items']);

        $this->postJson('/api/sales', ['items' => []])
            ->assertUnprocessable()->assertJsonValidationErrors(['items']);

        $this->postJson('/api/sales', ['items' => [['product_id' => 9999, 'quantity' => 1]]])
            ->assertUnprocessable()->assertJsonValidationErrors(['items.0.product_id']);

        $this->postJson('/api/sales', ['items' => [['product_id' => $product->id, 'quantity' => 0]]])
            ->assertUnprocessable()->assertJsonValidationErrors(['items.0.quantity']);

        $this->postJson('/api/sales', ['items' => [['product_id' => $product->id, 'quantity' => 1.5]]])
            ->assertUnprocessable()->assertJsonValidationErrors(['items.0.quantity']);

        $this->assertDatabaseCount('sales', 0);
    }
}