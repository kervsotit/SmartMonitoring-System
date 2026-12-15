<?php

namespace App\Models;

use App\Http\ReadCache;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;

class Product extends Model
{
    use HasFactory;

    protected static function booted(): void
    {
        static::updated(function (Product $product): void {
            $product->getConnection()->afterCommit(ReadCache::invalidate(...));
        });
    }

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
