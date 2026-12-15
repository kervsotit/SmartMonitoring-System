<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Factories\HasFactory;

class Product extends Model
{
    use HasFactory;

    protected $fillable = [
        'sku',
        'name',
        'category',
        'price',
        'stock_quantity',
        'reorder_level',
        'is_active',
    ];

        /**
         * Cast database values to the types the API should return.
         * `price` stays a string like "12.50" so money never becomes a float.
         *
         * @return array<string, string>
         */

    protected function casts(): array
    {

        return [
            'price' => 'decimal:2',
            'stock_quantity' => 'integer',
            'reorder_level' => 'integer',
            'is_active' => 'boolean',
        ];
    }

    public function saleItems(): HasMany
    {
        return $this->hasMany(SaleItem::class);
    }

}
