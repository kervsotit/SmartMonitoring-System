<?php

namespace Tests\Feature;

use App\Models\Product;
use App\Models\Supplier;
use App\Models\User;
use Database\Seeders\PurchasingSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class PurchasingTest extends TestCase
{
    use RefreshDatabase;

    private const ORDERS = '/api/purchase-orders';

    public function test_guest_access_is_denied(): void
    {
        $this->getJson('/api/suppliers')->assertUnauthorized();
        $this->postJson(self::ORDERS)->assertUnauthorized();
        $this->postJson(self::ORDERS.'/1/receipts')->assertUnauthorized();
    }

    public function test_supplier_archive_and_draft_rules(): void
    {
        $this->actingAs(User::factory()->create(), 'sanctum');
        $supplier = $this->postJson('/api/suppliers', ['name' => 'North'])->assertCreated()->json('data.id');
        $this->postJson('/api/suppliers', ['name' => 'North'])->assertUnprocessable();
        $product = Product::factory()->create();
        $line = ['product_id' => $product->id, 'quantity' => 2, 'unit_cost_cents' => 150];
        $draft = ['supplier_id' => $supplier, 'items' => [$line]];
        $this->postJson(self::ORDERS, ['items' => [$line, $line]] + $draft)->assertUnprocessable();
        $id = $this->postJson(self::ORDERS, $draft)->assertCreated()->json('data.id');
        $path = self::ORDERS.'/'.$id;
        $this->putJson($path, ['version' => 1, 'notes' => 'Delivery'] + $draft)->assertOk()->assertJsonPath('data.version', 2);
        $this->postJson($path.'/place', ['version' => 1])->assertConflict();
        $this->patchJson('/api/suppliers/'.$supplier, ['is_active' => false])->assertOk();
        $this->getJson('/api/suppliers?is_active=1')->assertJsonCount(0, 'data');
        $this->postJson($path.'/place', ['version' => 2])->assertUnprocessable();
        $this->postJson(self::ORDERS, $draft)->assertUnprocessable();
        $this->patchJson('/api/suppliers/'.$supplier, ['is_active' => true])->assertOk();
        $this->postJson($path.'/place', ['version' => 2])->assertOk();
        $this->putJson($path, ['version' => 3] + $draft)->assertConflict();
        $this->postJson($path.'/cancel', ['version' => 3])->assertOk()->assertJsonPath('data.status', 'cancelled');
        $this->postJson($path.'/receipts', ['version' => 4, 'reference' => 'A', 'items' => [$line]])->assertConflict();
        $this->assertSame($product->stock_quantity, $product->fresh()->stock_quantity);
    }

    public function test_partial_and_full_receiving_are_atomic_and_audited(): void
    {
        $this->actingAs(User::factory()->create(), 'sanctum');
        $products = Product::factory()->count(2)->create(['stock_quantity' => 4, 'price' => '12.50']);
        $items = $products->map(fn ($p) => ['product_id' => $p->id, 'quantity' => 3, 'unit_cost_cents' => 101])->all();
        $draft = ['supplier_id' => Supplier::factory()->create()->id, 'items' => $items, 'total_cents' => 1];
        $id = $this->postJson(self::ORDERS, $draft)->assertCreated()->assertJsonPath('data.total_cents', 606)->json('data.id');
        $path = self::ORDERS.'/'.$id;
        $this->postJson($path.'/place', ['version' => 1])->assertOk();
        $this->getJson(self::ORDERS.'?status=placed')->assertJsonPath('data.0.items_count', 2);
        $this->assertSame(4, $products[0]->fresh()->stock_quantity);
        $this->actingAs($receiver = User::factory()->create(), 'sanctum');
        $url = $path.'/receipts';
        $delivery = ['version' => 2, 'reference' => 'dr1', 'items' => [['quantity' => 1] + $items[0]]];
        $this->postJson($url, ['items' => [$items[0], ['quantity' => 4] + $items[1]]] + $delivery)->assertUnprocessable();
        $this->assertSame(4, $products[0]->fresh()->stock_quantity);
        $outside = Product::factory()->create();
        $this->postJson($url, ['items' => [['product_id' => $outside->id, 'quantity' => 1]]] + $delivery)->assertUnprocessable();
        $this->assertSame($outside->stock_quantity, $outside->fresh()->stock_quantity);
        $this->postJson($url, ['reference' => str_repeat('ß', 80)] + $delivery)->assertUnprocessable();
        $this->assertDatabaseCount('purchase_receipts', 0);
        $this->postJson($url, $delivery)->assertOk()->assertJsonPath('data.status', 'partial');
        $this->postJson($url, $delivery)->assertConflict();
        $this->postJson($url, ['version' => 3, 'reference' => ' DR1 '] + $delivery)->assertUnprocessable();
        $this->postJson($path.'/cancel', ['version' => 3])->assertConflict();
        $this->assertSame(5, $products[0]->fresh()->stock_quantity);
        $this->postJson($url, ['version' => 3, 'reference' => 'dr2', 'items' => [['quantity' => 2] + $items[0], $items[1]]])->assertOk()->assertJsonPath('data.status', 'received');
        $this->getJson($path)->assertJsonCount(2, 'data.receipts')->assertJsonPath('data.receipts.0.receiver.id', $receiver->id);
        foreach ($products as $product) {
            $this->assertSame(7, $product->fresh()->stock_quantity);
            $this->assertSame('12.50', $product->fresh()->price);
        }
    }

    public function test_inactive_products_block_placement_and_drafts_can_be_cancelled(): void
    {
        $this->actingAs(User::factory()->create(), 'sanctum');
        $this->seed(PurchasingSeeder::class);
        $path = self::ORDERS.'/'.$this->getJson(self::ORDERS)->json('data.0.id');
        Product::firstOrFail()->update(['is_active' => false]);
        $this->postJson($path.'/place', ['version' => 1])->assertUnprocessable();
        $this->postJson($path.'/cancel', ['version' => 1])->assertOk();
    }
}
