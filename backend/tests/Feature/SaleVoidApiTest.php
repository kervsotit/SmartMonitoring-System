<?php

namespace Tests\Feature;

use App\Models\User;
use App\Models\Product;
use App\Models\Sale;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class SaleVoidApiTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();

        $this->actingAs(User::factory()->create(), 'sanctum');
    }

    /**
     * Make a real sale through the API, the same way the app does.
     *
     * @param  array<int, array{0: Product, 1: int}>  $lines  [[product, quantity], ...]
     */
    private function sellThrough(array $lines): int
    {
        $items = array_map(
            fn ($line) => ['product_id' => $line[0]->id, 'quantity' => $line[1]],
            $lines,
        );

        return $this->postJson('/api/sales', ['items' => $items])
            ->assertCreated()
            ->json('data.id');
    }

    public function test_voiding_a_sale_marks_it_voided_and_puts_stock_back(): void
    {
        $coffee = Product::factory()->create(['stock_quantity' => 10]);
        $bread = Product::factory()->create(['stock_quantity' => 5]);
        $saleId = $this->sellThrough([[$coffee, 4], [$bread, 2]]);

        $this->assertSame(6, $coffee->fresh()->stock_quantity);
        $this->assertSame(3, $bread->fresh()->stock_quantity);

        $this->postJson("/api/sales/{$saleId}/void", ['reason' => 'Customer changed their mind'])
            ->assertOk()
            ->assertJsonPath('data.status', 'voided')
            ->assertJsonPath('data.void_reason', 'Customer changed their mind')
            ->assertJsonCount(2, 'data.items');

        $this->assertSame(10, $coffee->fresh()->stock_quantity);
        $this->assertSame(5, $bread->fresh()->stock_quantity);
        $this->assertNotNull(Sale::find($saleId)->voided_at);
    }

    public function test_the_reason_is_optional(): void
    {
        $product = Product::factory()->create(['stock_quantity' => 5]);
        $saleId = $this->sellThrough([[$product, 1]]);

        $this->postJson("/api/sales/{$saleId}/void")
            ->assertOk()
            ->assertJsonPath('data.status', 'voided')
            ->assertJsonPath('data.void_reason', null);
    }

    public function test_a_voided_sale_keeps_its_receipt_lines_and_prices(): void
    {
        $product = Product::factory()->create(['price' => 25, 'stock_quantity' => 5]);
        $saleId = $this->sellThrough([[$product, 2]]);

        $this->postJson("/api/sales/{$saleId}/void")->assertOk();

        $this->assertDatabaseHas('sales', ['id' => $saleId, 'total' => 50, 'status' => 'voided']);
        $this->assertDatabaseHas('sale_items', ['sale_id' => $saleId, 'quantity' => 2, 'unit_price' => 25]);
    }

    public function test_a_sale_cannot_be_voided_twice_and_stock_is_not_restored_twice(): void
    {
        $product = Product::factory()->create(['stock_quantity' => 10]);
        $saleId = $this->sellThrough([[$product, 4]]);

        $this->postJson("/api/sales/{$saleId}/void")->assertOk();
        $this->assertSame(10, $product->fresh()->stock_quantity);

        $this->postJson("/api/sales/{$saleId}/void")
            ->assertUnprocessable()
            ->assertJsonValidationErrors(['status']);

        $this->assertSame(10, $product->fresh()->stock_quantity);
    }

    public function test_stock_goes_back_even_if_the_product_was_deactivated_after_the_sale(): void
    {
        $product = Product::factory()->create(['stock_quantity' => 10]);
        $saleId = $this->sellThrough([[$product, 3]]);

        $product->update(['is_active' => false]);

        $this->postJson("/api/sales/{$saleId}/void")->assertOk();

        $this->assertSame(10, $product->fresh()->stock_quantity);
    }

    public function test_voiding_a_missing_sale_returns_404(): void
    {
        $this->postJson('/api/sales/999/void')->assertNotFound();
    }

    public function test_the_reason_cannot_be_too_long(): void
    {
        $product = Product::factory()->create(['stock_quantity' => 5]);
        $saleId = $this->sellThrough([[$product, 1]]);

        $this->postJson("/api/sales/{$saleId}/void", ['reason' => str_repeat('a', 256)])
            ->assertUnprocessable()
            ->assertJsonValidationErrors(['reason']);

        $this->assertSame('completed', Sale::find($saleId)->status);
        $this->assertSame(4, $product->fresh()->stock_quantity);
    }

    public function test_the_completed_scope_leaves_out_voided_sales(): void
    {
        $product = Product::factory()->create(['stock_quantity' => 20]);
        $keep = $this->sellThrough([[$product, 1]]);
        $cancel = $this->sellThrough([[$product, 2]]);

        $this->postJson("/api/sales/{$cancel}/void")->assertOk();

        $this->assertSame([$keep], Sale::completed()->pluck('id')->all());
        $this->assertSame(2, Sale::count());
    }
}