<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Http\DashboardCache;
use App\Http\Pagination;
use App\Models\Product;
use App\Models\PurchaseOrder;
use App\Models\Supplier;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

class PurchaseOrderController extends Controller
{
    private const LINES = [
        'items' => 'required|array|list|min:1|max:100',
        'items.*.product_id' => 'required|integer|min:1|distinct',
        'items.*.quantity' => 'required|integer|min:1|max:100000',
    ];

    private const DETAILS = ['items', 'creator:id,name', 'receipts.receiver:id,name'];

    public function index(Request $request): JsonResponse
    {
        $filters = $request->validate([...Pagination::rules(), 'status' => ['nullable', Rule::in(['draft', 'placed', 'partial', 'received', 'cancelled'])]]);
        $orders = PurchaseOrder::query()->withCount('items')->latest('id');
        if (isset($filters['status'])) {
            $orders->where('status', $filters['status']);
        }

        return Pagination::response($orders->paginate($filters['limit'] ?? 10));
    }

    public function show(PurchaseOrder $purchaseOrder): JsonResponse
    {
        return response()->json(['data' => $purchaseOrder->load(self::DETAILS)]);
    }

    public function store(Request $request): JsonResponse
    {
        return $this->saveDraft($request);
    }

    public function update(Request $request, PurchaseOrder $purchaseOrder): JsonResponse
    {
        return $this->saveDraft($request, $purchaseOrder);
    }

    private function saveDraft(Request $request, ?PurchaseOrder $existing = null): JsonResponse
    {
        $data = $request->validate([...self::LINES, 'supplier_id' => 'required|integer|min:1', 'expected_on' => 'nullable|date_format:Y-m-d', 'notes' => 'nullable|string|max:500', 'items.*.unit_cost_cents' => 'required|integer|min:1|max:99999999']);

        return DB::transaction(function () use ($request, $data, $existing): JsonResponse {
            $order = $existing ? $this->lockOrder($request, $existing, ['draft']) : new PurchaseOrder(['created_by' => $request->user()->id]);
            $supplier = $this->activeSupplier($data['supplier_id']);
            $products = $this->activeProducts(array_column($data['items'], 'product_id'));
            $lines = [];
            $total = 0;
            foreach ($data['items'] as $item) {
                $product = $products[(int) $item['product_id']];
                $total += $item['quantity'] * $item['unit_cost_cents'];
                $lines[] = ['product_id' => $product->id, 'product_name' => $product->name, 'sku' => $product->sku, 'quantity' => $item['quantity'], 'unit_cost_cents' => $item['unit_cost_cents']];
            }
            $order->fill(['supplier_id' => $supplier->id, 'supplier_name' => $supplier->name, 'expected_on' => $data['expected_on'] ?? null, 'notes' => $data['notes'] ?? null, 'total_cents' => $total])->save();
            if ($existing) {
                $order->items()->delete();
            }
            $order->items()->createMany($lines);

            return response()->json(['data' => $order->refresh()->load(self::DETAILS)], $existing ? 200 : 201);
        });
    }

    public function place(Request $request, PurchaseOrder $purchaseOrder): JsonResponse
    {
        return DB::transaction(function () use ($request, $purchaseOrder): JsonResponse {
            $order = $this->lockOrder($request, $purchaseOrder, ['draft']);
            $supplier = $this->activeSupplier($order->supplier_id);
            $this->activeProducts($order->items->pluck('product_id')->all());
            $order->update(['status' => 'placed', 'placed_at' => now(), 'supplier_name' => $supplier->name]);

            return $this->show($order);
        });
    }

    public function cancel(Request $request, PurchaseOrder $purchaseOrder): JsonResponse
    {
        return DB::transaction(function () use ($request, $purchaseOrder): JsonResponse {
            $order = $this->lockOrder($request, $purchaseOrder, ['draft', 'placed']);
            $order->update(['status' => 'cancelled', 'cancelled_at' => now()]);

            return $this->show($order);
        });
    }

    public function receive(Request $request, PurchaseOrder $purchaseOrder): JsonResponse
    {
        $data = $request->validate([...self::LINES, 'reference' => 'required|string|max:80']);
        $reference = mb_strtoupper(trim($data['reference']));
        if (mb_strlen($reference) > 80) {
            throw ValidationException::withMessages(['reference' => 'Use at most 80 characters after capitalization.']);
        }

        return DB::transaction(function () use ($request, $purchaseOrder, $data, $reference): JsonResponse {
            $order = $this->lockOrder($request, $purchaseOrder, ['placed', 'partial']);
            if ($order->receipts()->where('reference', $reference)->exists()) {
                throw ValidationException::withMessages(['reference' => 'This delivery was already recorded.']);
            }
            $lines = $order->items->keyBy('product_id');
            $products = $this->activeProducts(array_column($data['items'], 'product_id'));
            $received = [];
            foreach ($data['items'] as $item) {
                $id = (int) $item['product_id'];
                $line = $lines->get($id);
                $quantity = (int) $item['quantity'];
                if (! $line || $quantity > $line->quantity - $line->received) {
                    throw ValidationException::withMessages(['items' => 'Receive only outstanding quantities on this order.']);
                }
                $product = $products[$id];
                if ($product->stock_quantity > 2147483647 - $quantity) {
                    throw ValidationException::withMessages(['items' => 'The delivery exceeds the stock limit.']);
                }
                $product->stock_quantity += $quantity;
                $product->save();
                $line->received += $quantity;
                $line->save();
                $received[] = ['product_id' => $id, 'product_name' => $line->product_name, 'quantity' => $quantity];
            }
            $order->receipts()->create(['reference' => $reference, 'received_by' => $request->user()->id, 'items' => $received]);
            $order->update(['status' => $lines->every(fn ($line) => $line->received === $line->quantity) ? 'received' : 'partial']);
            DB::afterCommit(fn () => DashboardCache::invalidate());

            return $this->show($order);
        });
    }

    private function lockOrder(Request $request, PurchaseOrder $existing, array $allowed): PurchaseOrder
    {
        $request->validate(['version' => 'required|integer|min:1']);
        // Route binding runs before the transaction. Check the latest version under lock.
        $order = PurchaseOrder::query()->lockForUpdate()->findOrFail($existing->id);
        abort_if($order->version !== $request->integer('version') || ! in_array($order->status, $allowed, true), 409, 'Order changed or action unavailable. Reload the order.');
        $order->version++;

        return $order;
    }

    private function activeSupplier(int $id): Supplier
    {
        $supplier = Supplier::query()->lockForUpdate()->find($id);
        if (! $supplier?->is_active) {
            throw ValidationException::withMessages(['supplier_id' => 'Choose an active supplier.']);
        }

        return $supplier;
    }

    private function activeProducts(array $ids): Collection
    {
        $products = Product::query()->whereIn('id', $ids)->where('is_active', true)->orderBy('id')->lockForUpdate()->get()->keyBy('id');
        if (! $ids || $products->count() !== count($ids)) {
            throw ValidationException::withMessages(['items' => 'Choose active products only, once per order.']);
        }

        return $products;
    }
}
