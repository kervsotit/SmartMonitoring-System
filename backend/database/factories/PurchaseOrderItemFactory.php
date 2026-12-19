<?php

namespace Database\Factories;

use App\Models\Product;
use App\Models\PurchaseOrder;
use Illuminate\Database\Eloquent\Factories\Factory;

class PurchaseOrderItemFactory extends Factory
{
    public function definition(): array
    {
        return [
            'purchase_order_id' => PurchaseOrder::factory(),
            'product_id' => Product::factory(),
            'sku' => fn (array $attributes) => Product::findOrFail($attributes['product_id'])->sku,
            'product_name' => fn (array $attributes) => Product::findOrFail($attributes['product_id'])->name,
            'quantity' => 5, 'unit_cost_cents' => 1000,
        ];
    }
}
