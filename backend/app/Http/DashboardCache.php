<?php

namespace App\Http;

use Closure;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Str;

class DashboardCache
{
    private const VERSION_KEY = 'dashboard:version';

    public static function key(string $endpoint, int $days, string $date, ?string $version = null): string
    {
        $version ??= Cache::get(self::VERSION_KEY, 'initial');

        return "dashboard:{$version}:{$endpoint}:{$days}d:{$date}";
    }

    public static function report(Request $request, string $key, Closure $compute): array
    {
        if (! $request->headers->hasCacheControlDirective('no-cache')) {
            return Cache::remember($key, 60, $compute);
        }

        $data = $compute();
        Cache::put($key, $data, 60);

        return $data;
    }

    public static function invalidate(): void
    {
        ReadCache::invalidate();
        // A query already running at commit can only repopulate the old keys.
        $previous = Cache::get(self::VERSION_KEY, 'initial');
        Cache::forever(self::VERSION_KEY, (string) Str::uuid());
        $date = now()->toDateString();

        foreach (['summary', 'sales-performance', 'sales-by-category', 'top-products', 'product-performance'] as $endpoint) {
            foreach ([7, 30, 90] as $days) {
                Cache::forget(self::key($endpoint, $days, $date, $previous));
            }
        }

        Cache::forget(self::key('forecast', 30, $date, $previous));
    }
}
