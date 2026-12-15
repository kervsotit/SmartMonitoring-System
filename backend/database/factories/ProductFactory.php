<?php

namespace Database\Factories;

use App\Models\Product;
use Illuminate\Database\Eloquent\Factories\Factory;

/**
 * @extends Factory<Product>
 */
class ProductFactory extends Factory
{
    /**
     * Define the model's default state.
     *
     * @return array<string, mixed>
     */
    public function definition(): array
    {
        return [
            'sku' => strtoupper(fake()->unique()->bothify('SKU-####-??')),
            'name' => fake()->unique()->words(3, true),
            'category' => fake()->randomElement(['Beverages', 'Snacks', 'Household', 'Personal Care']),
            'price' => fake()->randomFloat(2, 1, 500),
            'stock_quantity' => fake()->numberBetween(0, 200),
            'reorder_level' => 5,
            'is_active' => true,
        ];
    }

    public function inactive(): static 
    {
        return $this->state(fn () => ['is_active' => false]);
    }
}
