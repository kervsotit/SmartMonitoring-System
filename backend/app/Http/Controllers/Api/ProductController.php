<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Http\DashboardCache;
use App\Http\InventoryPlan;
use App\Http\Pagination;
use App\Http\ReadCache;
use App\Models\Product;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;

class ProductController extends Controller
{
    /**
     * Display a listing of the resource.
     */
    public function index(Request $request): JsonResponse
    {
        $filters = $request->validate([
            ...Pagination::rules(),
            'search' => ['nullable', 'string', 'max:120'],
            'category' => ['nullable', 'string', 'max:100'],
            'is_active' => ['sometimes', 'boolean'],
            'include_metrics' => ['sometimes', 'boolean'],
            'include_inventory' => ['sometimes', 'boolean'],
            'stock' => ['sometimes', Rule::in(['in', 'low', 'out', 'available', 'reorder'])],
            'sort' => ['sometimes', Rule::in(['id', 'name', 'sku', 'price', 'stock_quantity', 'created_at'])],
            'direction' => ['sometimes', Rule::in(['asc', 'desc'])],
        ]);
        if (isset($filters['search'])) {
            $filters['search'] = trim($filters['search']);
        }

        $today = now()->startOfDay();
        $namespace = ($filters['include_inventory'] ?? false) ? 'products:inventory:'.$today->toDateString() : 'products:index';
        $data = ReadCache::remember($request, $namespace, function () use ($filters, $today): array {
            $products = Product::query();
            if (isset($filters['search']) && $filters['search'] !== '') {
                $term = '%'.mb_strtolower($filters['search']).'%';
                $products->where(fn ($query) => $query
                    ->whereRaw('LOWER(name) LIKE ?', [$term])
                    ->orWhereRaw('LOWER(sku) LIKE ?', [$term]));
            }
            if (isset($filters['category']) && $filters['category'] !== '') {
                $products->whereRaw('LOWER(category) = ?', [mb_strtolower($filters['category'])]);
            }
            if (isset($filters['is_active'])) {
                $products->where('is_active', (bool) $filters['is_active']);
            }
            if (isset($filters['stock'])) {
                $products->where('is_active', true);
                match ($filters['stock']) {
                    'out' => $products->where('stock_quantity', 0),
                    'reorder' => $products->whereColumn('stock_quantity', '<=', 'reorder_level'),
                    'low' => $products->where('stock_quantity', '>', 0)->whereColumn('stock_quantity', '<=', 'reorder_level'),
                    'in' => $products->whereColumn('stock_quantity', '>', 'reorder_level'),
                    'available' => $products->where('stock_quantity', '>', 0),
                };
            }

            $summary = (clone $products)->toBase()
                ->selectRaw('COUNT(*) as total')
                ->selectRaw('COUNT(CASE WHEN is_active = ? AND stock_quantity > 0 AND stock_quantity <= reorder_level THEN 1 END) as low_stock', [true])
                ->selectRaw('COUNT(CASE WHEN is_active = ? AND stock_quantity > reorder_level THEN 1 END) as in_stock', [true])
                ->selectRaw('COUNT(CASE WHEN is_active = ? AND stock_quantity = 0 THEN 1 END) as out_of_stock', [true])
                ->first();

            if ($filters['include_metrics'] ?? true) {
                $yearToDateSales = DB::table('sale_items')
                    ->join('sales', 'sales.id', '=', 'sale_items.sale_id')
                    ->where('sales.status', 'completed')
                    ->where('sales.created_at', '>=', now()->startOfYear())
                    ->select('sale_items.product_id')
                    ->selectRaw('SUM(sale_items.quantity) as units_ytd')
                    ->selectRaw('SUM(sale_items.line_total) as revenue_ytd')
                    ->groupBy('sale_items.product_id');

                $products
                    ->leftJoinSub($yearToDateSales, 'product_ytd', function ($join): void {
                        $join->on('product_ytd.product_id', '=', 'products.id');
                    })
                    ->addSelect('products.*')
                    ->addSelect(DB::raw('COALESCE(product_ytd.units_ytd, 0) as units_ytd'))
                    ->addSelect(DB::raw('COALESCE(product_ytd.revenue_ytd, 0) as revenue_ytd'));
            }

            $page = $products->orderBy($filters['sort'] ?? 'name', $filters['direction'] ?? 'asc')
                ->orderBy('id')
                ->paginate((int) ($filters['limit'] ?? 10), ['*'], 'page', (int) ($filters['page'] ?? 1), (int) $summary->total);

            if ($filters['include_inventory'] ?? false) {
                InventoryPlan::attach($page->getCollection(), $today);
            }

            return Pagination::response($page, ['summary' => [
                'total' => (int) $summary->total,
                'low_stock' => (int) $summary->low_stock,
                'in_stock' => (int) $summary->in_stock,
                'out_of_stock' => (int) $summary->out_of_stock,
            ]])->getData(true);
        });

        return response()->json($data);
    }

    /**
     * Store a newly created resource in storage.
     */
    public function store(Request $request): JsonResponse
    {
        $product = Product::create($request->validate($this->rules()));

        DB::afterCommit(fn () => DashboardCache::invalidate());

        return response()->json([
            'data' => $product->refresh(),
        ], 201);
    }

    /**
     * Display the specified resource.
     */
    public function show(Request $request, int $product): JsonResponse
    {
        $data = ReadCache::remember(
            $request,
            "products:show:{$product}",
            fn (): array => ['data' => Product::findOrFail($product)->toArray()],
        );

        return response()->json($data);
    }

    /**
     * Update the specified resource in storage.
     */
    public function update(Request $request, Product $product): JsonResponse
    {
        $product->update($request->validate($this->rules($product)));

        DB::afterCommit(fn () => DashboardCache::invalidate());

        return response()->json(['data' => $product]);
    }

    /**
     * Remove the specified resource from storage.
     */
    public function destroy(Product $product): JsonResponse
    {
        $product->update(['is_active' => false]);

        DB::afterCommit(fn () => DashboardCache::invalidate());

        return response()->json(['data' => $product]);
    }

    private function rules(?Product $product = null): array
    {
        $presence = $product ? ['sometimes', 'required'] : ['required'];

        return [
            'sku' => [...$presence, 'string', 'max:50', Rule::unique('products', 'sku')->ignore($product)],
            'name' => [...$presence, 'string', 'max:255'],
            'category' => ['nullable', 'string', 'max:100'],
            // decimal(10, 2) holds up to 99,999,999.99
            'price' => [...$presence, 'numeric', 'min:0', 'max:99999999.99'],
            'stock_quantity' => [...$presence, 'integer', 'min:0', 'max:4294967295'],
            'reorder_level' => ['sometimes', 'integer', 'min:0', 'max:4294967295'],
            'is_active' => ['sometimes', 'boolean'],
        ];
    }
}
