<?php

namespace App\Http;

use Illuminate\Support\Facades\Cache;

class DashboardCache
{
    public static function key(string $endpoint, int $days, string $date): string
    {
        return "dashboard:{$endpoint}:{$days}d:{$date}";
    }

    public static function invalidate(): void
    {
        ReadCache::invalidate();
        $date = now()->toDateString();

        foreach (['summary', 'sales-performance', 'sales-by-category', 'top-products', 'product-performance'] as $endpoint) {
            foreach ([7, 30, 90] as $days) {
                Cache::forget(self::key($endpoint, $days, $date));
            }
        }

        Cache::forget(self::key('forecast', 30, $date));
    }
}
