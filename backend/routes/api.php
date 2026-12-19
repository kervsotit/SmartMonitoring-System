<?php

use App\Http\Controllers\Api\AuthController;
use App\Http\Controllers\Api\DashboardController;
use App\Http\Controllers\Api\ForecastController;
use App\Http\Controllers\Api\ProductController;
use App\Http\Controllers\Api\PurchaseOrderController;
use App\Http\Controllers\Api\SaleController;
use App\Http\Controllers\Api\SettingsController;
use App\Http\Controllers\Api\SupplierController;
use Illuminate\Support\Facades\Route;

Route::post('/login', [
    AuthController::class,
    'login',
])->middleware('throttle:5,1');

Route::middleware('auth:sanctum')->group(function () {
    Route::apiResource('suppliers', SupplierController::class)->only(['index', 'store', 'update']);
    Route::apiResource('purchase-orders', PurchaseOrderController::class)->only(['index', 'store', 'show', 'update']);
    Route::post('purchase-orders/{purchaseOrder}/place', [PurchaseOrderController::class, 'place']);
    Route::post('purchase-orders/{purchaseOrder}/cancel', [PurchaseOrderController::class, 'cancel']);
    Route::post('purchase-orders/{purchaseOrder}/receipts', [PurchaseOrderController::class, 'receive']);
    Route::post('/logout', [
        AuthController::class,
        'logout',
    ]);

    Route::get('/user', [AuthController::class, 'user']);

    Route::get('/settings', [SettingsController::class, 'show']);
    Route::put('/settings', [SettingsController::class, 'update']);

    Route::apiResource('products', ProductController::class);

    Route::apiResource('sales', SaleController::class)
        ->only(['index', 'store', 'show']);

    Route::post('/sales/{sale}/void', [
        SaleController::class,
        'void',
    ]);

    Route::prefix('dashboard')->group(function () {
        Route::get('/summary', [
            DashboardController::class,
            'summary',
        ]);

        Route::get('/sales-performance', [
            DashboardController::class,
            'salesPerformance',
        ]);

        Route::get('/sales-by-category', [
            DashboardController::class,
            'salesByCategory',
        ]);
        Route::get('/top-products', [
            DashboardController::class,
            'topProducts',
        ]);

        Route::get('/product-performance', [
            DashboardController::class,
            'productPerformance',
        ]);
        Route::get('/forecast', [
            DashboardController::class,
            'forecast',
        ]);

        Route::get('/darts-forecast', [
            ForecastController::class,
            'show',
        ]);

        Route::get('/recent-sales', [
            DashboardController::class,
            'recentSales',
        ]);
    });
});
