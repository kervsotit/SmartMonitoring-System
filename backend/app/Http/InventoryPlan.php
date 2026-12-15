<?php

namespace App\Http;

use App\Models\Product;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

class InventoryPlan
{
    private const HISTORY_DAYS = 30;

    private const TARGET_DAYS = 14;

    private const MIN_HISTORY_DAYS = 7;

    private const MIN_SELLING_DAYS = 2;

    /**
     * Load one aggregate for the requested page. Exclude today and the day
     * each product was created so partial days never dilute the sales rate.
     *
     * @param  Collection<int, Product>  $products
     */
    public static function attach(Collection $products, Carbon $today): void
    {
        $ids = $products->where('is_active', true)->pluck('id');
        $sales = $ids->isEmpty() ? collect() : DB::table('sale_items')
            ->join('sales', 'sales.id', '=', 'sale_items.sale_id')
            ->join('products', 'products.id', '=', 'sale_items.product_id')
            ->whereIn('sale_items.product_id', $ids)
            ->where('sales.status', 'completed')
            ->where('sales.created_at', '>=', $today->copy()->subDays(self::HISTORY_DAYS))
            ->where('sales.created_at', '<', $today)
            ->whereRaw('DATE(sales.created_at) > DATE(products.created_at)')
            ->groupBy('sale_items.product_id')
            ->select('sale_items.product_id')
            ->selectRaw('SUM(sale_items.quantity) AS units, COUNT(DISTINCT DATE(sales.created_at)) AS selling_days')
            ->get()->keyBy('product_id');

        foreach ($products as $product) {
            $row = $sales->get($product->id);
            $start = $product->created_at?->copy()->startOfDay()->addDay();
            $days = $start ? max(0, min(self::HISTORY_DAYS, (int) $start->diffInDays($today))) : 0;
            $units = (int) ($row->units ?? 0);
            $reliable = $days >= self::MIN_HISTORY_DAYS && ($row->selling_days ?? 0) >= self::MIN_SELLING_DAYS && $units > 0;
            $stock = $product->stock_quantity;

            $product->setAttribute('inventory', $product->is_active ? [
                'history_days' => $days,
                'units_sold' => $units,
                'daily_units' => $reliable ? round($units / $days, 2) : null,
                'days_left' => $reliable ? round($stock * $days / $units, 1) : null,
                'target_days' => self::TARGET_DAYS,
                'suggested_units' => $reliable ? max(0, (int) ceil($units * self::TARGET_DAYS / $days) - $stock) : null,
            ] : null);
        }
    }
}
