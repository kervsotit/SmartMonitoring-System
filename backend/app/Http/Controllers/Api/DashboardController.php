<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Http\DashboardCache;
use App\Http\Pagination;
use App\Http\ReadCache;
use App\Models\Product;
use App\Models\Sale;
use App\Models\SaleItem;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Cache;

class DashboardController extends Controller
{
    // Convert the selected period into a number of days.
    private function periodDays(Request $request): int
    {
        $validated = $request->validate([
            'period' => ['sometimes', 'in:7d,30d,90d'],
        ]);

        return match ($validated['period'] ?? '30d') {
            '7d' => 7,
            '90d' => 90,
            default => 30,
        };
    }

    // ACTION 1: Summary cards at the top of the dashboard.
    public function summary(Request $request): JsonResponse
    {
        $days = $this->periodDays($request);
        $today = now()->startOfDay();

        $data = Cache::remember(DashboardCache::key('summary', $days, $today->toDateString()), 60, function () use ($days, $today): array {
            $start = $today->copy()->subDays($days - 1);
            $end = $today->copy()->endOfDay();

            $sales = Sale::completed()
                ->whereBetween('created_at', [$start, $end])
                ->selectRaw('COALESCE(SUM(total), 0) as revenue, COUNT(*) as orders')
                ->first();

            $revenue = (float) $sales->revenue;
            $orders = (int) $sales->orders;

            return [
                'period' => "{$days}d",
                'total_sales' => number_format(
                    (float) $revenue, 2, '.', ''
                ),
                'total_orders' => $orders,
                'total_products' => Product::where(
                    'is_active', true
                )->count(),
                'average_sales' => number_format(
                    $orders > 0 ? $revenue / $orders : 0,
                    2, '.', ''
                ),
            ];
        });

        return response()->json(['data' => $data]);
    }

    // ACTION 2: Daily revenue for the chart.
    public function salesPerformance(Request $request): JsonResponse
    {
        $days = $this->periodDays($request);
        $today = now()->startOfDay();

        $data = DashboardCache::report($request, DashboardCache::key('sales-performance', $days, $today->toDateString()), function () use ($days, $today): array {
            $currentStart = $today->copy()->subDays($days - 1);
            $currentEnd = $today->copy()->endOfDay();

            $previousStart = $currentStart->copy()->subDays($days);
            $previousEnd = $currentStart->copy()->subSecond();

            $current = $this->dailyRevenue(
                $currentStart, $currentEnd, $days
            );

            $previous = $this->dailyRevenue(
                $previousStart, $previousEnd, $days
            );

            return [
                'period' => "{$days}d",
                'current_period' => $current,
                'previous_period' => $previous,
            ];
        });

        return response()->json(['data' => $data]);
    }

    // Helper: make sure every day appears, even with zero sales.
    private function dailyRevenue(
        Carbon $start,
        Carbon $end,
        int $days
    ): array {
        $rows = Sale::completed()
            ->whereBetween('created_at', [$start, $end])
            ->selectRaw('DATE(created_at) as sale_date, SUM(total) as revenue')
            ->groupBy('sale_date')
            ->orderBy('sale_date')
            ->get()
            ->keyBy('sale_date');

        $result = [];

        for ($i = 0; $i < $days; $i++) {
            $date = $start->copy()->addDays($i)->toDateString();

            $result[] = [
                'date' => $date,
                'revenue' => number_format(
                    (float) ($rows[$date]->revenue ?? 0),
                    2, '.', ''
                ),
            ];
        }

        return $result;
    }

    // Revenue grouped by product category for the selected period.
    public function salesByCategory(Request $request): JsonResponse
    {
        $days = $this->periodDays($request);
        $today = now()->startOfDay();

        $data = Cache::remember(DashboardCache::key('sales-by-category', $days, $today->toDateString()), 60, function () use ($days, $today): array {
            $start = $today->copy()->subDays($days - 1);
            $end = $today->copy()->endOfDay();

            $categorySales = SaleItem::query()
                ->join('sales', 'sales.id', '=', 'sale_items.sale_id')
                ->join('products', 'products.id', '=', 'sale_items.product_id')
                ->where('sales.status', 'completed')
                ->whereBetween('sales.created_at', [$start, $end]);

            $totalRevenue = (float) (clone $categorySales)->sum('sale_items.line_total');
            $categories = $categorySales
                ->selectRaw("COALESCE(NULLIF(products.category, ''), 'Uncategorized') as category")
                ->selectRaw('SUM(sale_items.line_total) as revenue')
                ->groupByRaw("COALESCE(NULLIF(products.category, ''), 'Uncategorized')")
                ->orderByDesc('revenue')
                ->orderBy('category')
                ->limit(9)
                ->get();

            $result = $categories->map(fn ($category) => [
                'category' => $category->category,
                'revenue' => number_format((float) $category->revenue, 2, '.', ''),
                'share' => $totalRevenue > 0
                    ? round(((float) $category->revenue / $totalRevenue) * 100, 1)
                    : 0,
            ]);

            $otherRevenue = round($totalRevenue - (float) $categories->sum('revenue'), 2);
            if ($otherRevenue > 0) {
                $result->push([
                    'category' => 'Other categories (combined)',
                    'revenue' => number_format($otherRevenue, 2, '.', ''),
                    'share' => round($otherRevenue / $totalRevenue * 100, 1),
                ]);
            }

            return [
                'period' => "{$days}d",
                'categories' => $result->all(),
            ];
        });

        return response()->json(['data' => $data]);
    }

    // ACTION 3: Products ranked by units sold and revenue.
    public function topProducts(Request $request): JsonResponse
    {
        $days = $this->periodDays($request);
        $today = now()->startOfDay();

        $data = DashboardCache::report($request, DashboardCache::key('top-products', $days, $today->toDateString()), function () use ($days, $today): array {
            $start = $today->copy()->subDays($days - 1);
            $end = $today->copy()->endOfDay();

            $products = SaleItem::query()
                ->join('sales', 'sales.id', '=', 'sale_items.sale_id')
                ->join('products', 'products.id', '=', 'sale_items.product_id')
                ->where('sales.status', 'completed')
                ->whereBetween('sales.created_at', [$start, $end])
                ->select(
                    'products.id',
                    'products.name'
                )
                ->selectRaw('SUM(sale_items.quantity) as units_sold')
                ->selectRaw('SUM(sale_items.line_total) as revenue')
                ->groupBy('products.id', 'products.name')
                ->orderByDesc('units_sold')
                ->orderByDesc('revenue')
                ->limit(5)
                ->get()
                ->values()
                ->map(fn ($product, $index) => [
                    'rank' => $index + 1,
                    'product_id' => $product->id,
                    'product' => $product->name,
                    'units_sold' => (int) $product->units_sold,
                    'revenue' => number_format(
                        (float) $product->revenue, 2, '.', ''
                    ),
                ]);

            return [
                'period' => "{$days}d",
                'products' => $products->all(),
            ];
        });

        return response()->json(['data' => $data]);
    }

    // Products ranked by revenue for the selected period.
    public function productPerformance(Request $request): JsonResponse
    {
        $days = $this->periodDays($request);
        $today = now()->startOfDay();

        $data = Cache::remember(DashboardCache::key('product-performance', $days, $today->toDateString()), 60, function () use ($days, $today): array {
            $start = $today->copy()->subDays($days - 1);
            $end = $today->copy()->endOfDay();

            $products = SaleItem::query()
                ->join('sales', 'sales.id', '=', 'sale_items.sale_id')
                ->join('products', 'products.id', '=', 'sale_items.product_id')
                ->where('sales.status', 'completed')
                ->whereBetween('sales.created_at', [$start, $end])
                ->select('products.id', 'products.name', 'products.category')
                ->selectRaw('SUM(sale_items.quantity) as units_sold')
                ->selectRaw('SUM(sale_items.line_total) as revenue')
                ->groupBy('products.id', 'products.name', 'products.category')
                ->orderByDesc('revenue')
                ->orderByDesc('units_sold')
                ->limit(5)
                ->get()
                ->values()
                ->map(fn ($product, $index) => [
                    'rank' => $index + 1,
                    'product_id' => $product->id,
                    'product' => $product->name,
                    'category' => $product->category ?: 'Uncategorized',
                    'units_sold' => (int) $product->units_sold,
                    'revenue' => number_format((float) $product->revenue, 2, '.', ''),
                ]);

            return [
                'period' => "{$days}d",
                'products' => $products->all(),
            ];
        });

        return response()->json(['data' => $data]);
    }

    // ACTION 4: A simple baseline sales forecast.
    public function forecast(): JsonResponse
    {
        $today = now()->startOfDay();

        $data = Cache::remember(DashboardCache::key('forecast', 30, $today->toDateString()), 60, function () use ($today): array {
            $last30 = (float) Sale::completed()
                ->whereBetween('created_at', [
                    $today->copy()->subDays(30),
                    $today->copy()->subSecond(),
                ])
                ->sum('total');

            $previous30 = (float) Sale::completed()
                ->whereBetween('created_at', [
                    $today->copy()->subDays(60),
                    $today->copy()->subDays(30)->subSecond(),
                ])
                ->sum('total');

            $forecast = $last30;

            $growth = $previous30 > 0
                ? (($last30 - $previous30) / $previous30) * 100
                : null;

            return [
                'forecast_period' => 'next_30_days',
                'forecasted_sales' => number_format(
                    $forecast, 2, '.', ''
                ),
                'growth_percentage' => $growth === null
                    ? null : round($growth, 2),
                'method' => 'last_30_days_revenue_baseline',
                'accuracy_percentage' => null,
            ];
        });

        return response()->json(['data' => $data]);
    }

    // ACTION 5: The newest transactions in the table.
    public function recentSales(Request $request): JsonResponse
    {
        $parameters = $request->validate(Pagination::rules());
        $data = ReadCache::remember($request, 'dashboard:recent-sales', function () use ($parameters): array {
            $sales = Sale::query()
                ->select('id', 'reference', 'created_at', 'total', 'status')
                ->with(['items:id,sale_id,product_id,quantity', 'items.product:id,name'])
                ->orderByDesc('created_at')
                ->orderByDesc('id')
                ->paginate((int) ($parameters['limit'] ?? 10), ['*'], 'page', (int) ($parameters['page'] ?? 1))
                ->through(fn ($sale) => [
                    'id' => $sale->id,
                    'reference' => $sale->reference,
                    'date' => $sale->created_at?->toDateString(),
                    'products' => $sale->items
                        ->map(fn ($item) => $item->product?->name)
                        ->filter()
                        ->values(),
                    'quantity' => (int) $sale->items->sum('quantity'),
                    'total' => (string) $sale->total,
                    'status' => $sale->status,
                ]);

            return Pagination::response($sales)->getData(true);
        });

        return response()->json($data);
    }
}
