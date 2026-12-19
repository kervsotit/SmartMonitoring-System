<?php

namespace Database\Factories;

use App\Models\Supplier;
use App\Models\User;
use Illuminate\Database\Eloquent\Factories\Factory;

class PurchaseOrderFactory extends Factory
{
    public function definition(): array
    {
        return [
            'supplier_id' => Supplier::factory(),
            'supplier_name' => fn (array $attributes) => Supplier::findOrFail($attributes['supplier_id'])->name,
            'created_by' => User::factory(),
            'total_cents' => 0,
        ];
    }
}
