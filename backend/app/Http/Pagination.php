<?php

namespace App\Http;

use Illuminate\Http\JsonResponse;
use Illuminate\Pagination\LengthAwarePaginator;

class Pagination
{
    public static function rules(): array
    {
        return [
            'page' => ['sometimes', 'required', 'integer', 'min:1', 'max:2147483647'],
            'limit' => ['sometimes', 'required', 'integer', 'min:1', 'max:100'],
        ];
    }

    public static function response(LengthAwarePaginator $page, array $extra = []): JsonResponse
    {
        return response()->json([
            ...$page->withQueryString()->toArray(),
            'success' => true,
            'pagination' => [
                'currentPage' => $page->currentPage(),
                'pageSize' => $page->perPage(),
                'totalRecords' => $page->total(),
                'totalPages' => (int) ceil($page->total() / $page->perPage()),
                'hasNextPage' => $page->hasMorePages(),
                'hasPreviousPage' => $page->currentPage() > 1,
            ],
            ...$extra,
        ]);
    }
}
