<?php

namespace App\Models;

use App\Http\ReadCache;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;

class Sale extends Model
{
    protected static function booted(): void
    {
        static::updated(function (Sale $sale): void {
            $sale->getConnection()->afterCommit(ReadCache::invalidate(...));
        });
    }

    protected $fillable = [
        'reference',
        'total',
        'payment_method',
        'status',
        'voided_at',
        'void_reason',
    ];

    protected function casts(): array
    {
        return [
            'total' => 'decimal:2',
            'voided_at' => 'datetime',
        ];
    }

    public function items(): HasMany
    {
        return $this->hasMany(SaleItem::class);
    }

    public function scopeCompleted(Builder $query): Builder
    {
        return $query->where('status', 'completed');
    }
}
