<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Http\DashboardCache;
use App\Http\Pagination;
use App\Http\ReadCache;
use App\Models\Product;
use App\Models\Sale;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

class SaleController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $filters = $request->validate([
            ...Pagination::rules(),
            'search' => ['nullable', 'string', 'max:120'],
            'category' => ['nullable', 'string', 'max:100'],
            'from' => ['nullable', 'date_format:Y-m-d'],
            'to' => ['nullable', 'date_format:Y-m-d'],
            'status' => ['sometimes', Rule::in(['completed', 'voided'])],
            'sort' => ['sometimes', Rule::in(['id', 'created_at', 'reference', 'total'])],
            'direction' => ['sometimes', Rule::in(['asc', 'desc'])],
        ]);

        $data = ReadCache::remember($request, 'sales:index', function () use ($filters): array {
            $sales = Sale::query()
                ->with(['items.product'])
                ->withCount('items');

            if (! empty($filters['search'])) {
                $term = $filters['search'];
                $sales->where(function ($query) use ($term) {
                    $query->whereRaw('LOWER(reference) LIKE ?', ['%'.strtolower($term).'%'])
                        ->orWhereHas('items.product', function ($products) use ($term) {
                            $products->whereRaw('LOWER(name) LIKE ?', ['%'.strtolower($term).'%'])
                                ->orWhereRaw('LOWER(sku) LIKE ?', ['%'.strtolower($term).'%']);
                        });
                });
            }

            if (! empty($filters['category'])) {
                $sales->whereHas('items.product', fn ($products) => $products->where('category', $filters['category'])
                );
            }

            if (! empty($filters['from'])) {
                $sales->whereDate('created_at', '>=', $filters['from']);
            }

            if (! empty($filters['to'])) {
                $sales->whereDate('created_at', '<=', $filters['to']);
            }

            if (isset($filters['status'])) {
                $sales->where('status', $filters['status']);
            }

            return Pagination::response($sales
                ->orderBy($filters['sort'] ?? 'id', $filters['direction'] ?? 'desc')
                ->orderByDesc('id')
                ->paginate((int) ($filters['limit'] ?? 10), ['*'], 'page', (int) ($filters['page'] ?? 1)))
                ->getData(true);
        });

        return response()->json($data);
    }

    public function store(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'payment_method' => ['sometimes', 'string', 'max:30'],
            'items' => ['required', 'array', 'min:1'],
            'items.*.product_id' => ['required', 'integer', 'exists:products,id'],
            'items.*.quantity' => ['required', 'integer', 'min:1', 'max:100000'],
        ]);

        $wanted = collect($validated['items'])
            ->groupBy('product_id')
            ->map(fn ($lines) => $lines
                ->sum('quantity'));

        $sale = DB::transaction(function () use ($validated, $wanted) {
            $products = Product::whereIn('id', $wanted->keys())
                ->lockForUpdate()
                ->get()
                ->keyBy('id');

            $problems = [];

            foreach ($wanted as $productId => $quantity) {
                $product = $products[$productId];

                if (! $product->is_active) {
                    $problems[] = "{$product->name} is not available for sale.";
                } elseif ($product->stock_quantity < $quantity) {
                    $problems[] = "Not enough stock for {$product->name} "
                    ."(have {$product->stock_quantity}, need {$quantity}).";
                }
            }

            if ($problems) {
                throw ValidationException::withMessages(['items' => $problems]);
            }

            $sale = Sale::create([
                'reference' => (string) Str::uuid(),
                'total' => '0.00',
                'payment_method' => $validated['payment_method'] ?? 'cash',
                'status' => 'completed',
            ]);

            $totalCents = 0;

            foreach ($wanted as $productId => $quantity) {
                $product = $products[$productId];
                $unitCents = (int) round($product->price * 100);
                $lineCents = $unitCents * $quantity;
                $totalCents += $lineCents;

                $sale->items()->create([
                    'product_id' => $product->id,
                    'quantity' => $quantity,
                    'unit_price' => $this->money($unitCents),
                    'line_total' => $this->money($lineCents),
                ]);

                $product->decrement('stock_quantity', $quantity);
            }

            $sale->update([
                'reference' => 'TXN-'.str_pad($sale->id, 6, '0', STR_PAD_LEFT),
                'total' => $this->money($totalCents),
            ]);

            DB::afterCommit(fn () => DashboardCache::invalidate());

            return $sale;
        });

        return response()->json(['data' => $sale->load('items.product')], 201);
    }

    public function show(Request $request, int $sale): JsonResponse
    {
        $data = ReadCache::remember(
            $request,
            "sales:show:{$sale}",
            fn (): array => ['data' => Sale::with('items.product')->findOrFail($sale)->toArray()],
        );

        return response()->json($data);
    }

    public function void(Request $request, Sale $sale): JsonResponse
    {
        $validated = $request->validate([
            'reason' => [
                'nullable',
                'string',
                'max:255',
            ],
        ]);

        DB::transaction(function () use ($sale, $validated) {
            $locked = Sale::whereKey($sale->id)
                ->lockForUpdate()
                ->firstOrFail();

            if ($locked->status !== 'completed') {
                throw ValidationException::withMessages([
                    'status' => ['Only a completed sale can be voided'],
                ]);
            }

            foreach ($locked->items as $item) {
                Product::whereKey($item->product_id)->increment('stock_quantity', $item->quantity);
            }

            $locked->update([
                'status' => 'voided',
                'voided_at' => now(),
                'void_reason' => $validated['reason'] ?? null,
            ]);

            DB::afterCommit(fn () => DashboardCache::invalidate());
        });

        return response()->json([
            'data' => $sale->fresh()->load('items.product'),
        ]);
    }

    private function money(int $cents): string
    {
        return number_format($cents / 100, 2, '.', '');
    }
}
