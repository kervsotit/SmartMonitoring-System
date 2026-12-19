<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Http\Pagination;
use App\Models\Supplier;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

class SupplierController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $filters = $request->validate([...Pagination::rules(), 'search' => 'nullable|string|max:150', 'is_active' => 'sometimes|boolean']);
        $query = Supplier::query()->orderBy('name');
        if (isset($filters['search'])) {
            $query->whereLike('name', '%'.$filters['search'].'%');
        }
        if (isset($filters['is_active'])) {
            $query->where('is_active', $filters['is_active']);
        }

        return Pagination::response($query->paginate($filters['limit'] ?? 10));
    }

    public function store(Request $request): JsonResponse
    {
        $supplier = Supplier::create($this->validated($request));

        return response()->json(['data' => $supplier->refresh()], 201);
    }

    public function update(Request $request, Supplier $supplier): JsonResponse
    {
        $supplier->update($this->validated($request, $supplier));

        return response()->json(['data' => $supplier->refresh()]);
    }

    private function validated(Request $request, ?Supplier $supplier = null): array
    {
        return $request->validate([
            'name' => [...($supplier ? ['sometimes'] : []), 'required', 'string', 'max:150', Rule::unique('suppliers')->ignore($supplier)],
            'contact' => 'nullable|string|max:120', 'phone' => 'nullable|string|max:40', 'email' => 'nullable|email|max:255', 'is_active' => 'sometimes|boolean',
        ]);
    }
}
