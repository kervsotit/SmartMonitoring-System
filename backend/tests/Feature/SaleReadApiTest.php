<?php

namespace Tests\Feature;

use App\Models\User;
use App\Models\Product;
use App\Models\Sale;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class SaleReadApiTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();

        $this->actingAs(User::factory()->create(), 'sanctum');
    }

    /**
     * Save a finished sale straight into the database (no need to go through the API).
     */
    private function makeSale(int $number, int $lines = 1): Sale
    {
        $sale = Sale::create([
            'reference' => 'TXN-'.str_pad($number, 6, '0', STR_PAD_LEFT),
            'total' => 100 * $lines,
        ]);

        for ($i = 0; $i < $lines; $i++) {
            $sale->items()->create([
                'product_id' => Product::factory()->create()->id,
                'quantity' => 1,
                'unit_price' => 100,
                'line_total' => 100,
            ]);
        }

        return $sale;
    }

    public function test_index_is_empty_when_there_are_no_sales(): void
    {
        $this->getJson('/api/sales')
            ->assertOk()
            ->assertJsonCount(0, 'data')
            ->assertJsonPath('total', 0);
    }

    public function test_index_lists_newest_sales_first_with_a_line_count(): void
    {
        $this->makeSale(1, lines: 1);
        $this->makeSale(2, lines: 3);

        $this->getJson('/api/sales')
            ->assertOk()
            ->assertJsonCount(2, 'data')
            ->assertJsonPath('data.0.reference', 'TXN-000002')
            ->assertJsonPath('data.0.items_count', 3)
            ->assertJsonPath('data.0.total', '300.00')
            ->assertJsonPath('data.1.reference', 'TXN-000001')
            ->assertJsonPath('data.1.items_count', 1);
    }

    public function test_index_splits_sales_into_pages_of_ten(): void
    {
        foreach (range(1, 12) as $number) {
            $this->makeSale($number);
        }

        $this->getJson('/api/sales')
            ->assertOk()
            ->assertJsonCount(10, 'data')
            ->assertJsonPath('last_page', 2);

        $this->getJson('/api/sales?page=2')
            ->assertOk()
            ->assertJsonCount(2, 'data')
            ->assertJsonPath('data.1.reference', 'TXN-000001');
    }

    public function test_show_returns_one_sale_with_its_lines_and_products(): void
    {
        $sale = $this->makeSale(1, lines: 2);

        $this->getJson("/api/sales/{$sale->id}")
            ->assertOk()
            ->assertJsonPath('data.reference', 'TXN-000001')
            ->assertJsonPath('data.status', 'completed')
            ->assertJsonCount(2, 'data.items')
            ->assertJsonPath('data.items.0.unit_price', '100.00')
            ->assertJsonStructure(['data' => ['items' => [['product' => ['id', 'name', 'sku']]]]]);
    }

    public function test_show_returns_404_for_a_missing_sale(): void
    {
        $this->getJson('/api/sales/999')->assertNotFound();
    }

    public function test_sales_cannot_be_edited_or_deleted_through_the_api(): void
    {
        $sale = $this->makeSale(1);

        $this->putJson("/api/sales/{$sale->id}", ['total' => 1])->assertStatus(405);
        $this->deleteJson("/api/sales/{$sale->id}")->assertStatus(405);

        $this->assertDatabaseHas('sales', ['id' => $sale->id, 'total' => 100]);
    }
}