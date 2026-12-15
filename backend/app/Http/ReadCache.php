<?php

namespace App\Http;

use Closure;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Str;

class ReadCache
{
    private const VERSION_KEY = 'api-read-cache:version';

    public static function remember(
        Request $request,
        string $namespace,
        Closure $callback,
        int $seconds = 10,
    ): mixed {
        return Cache::remember(self::key($request, $namespace), $seconds, $callback);
    }

    public static function rememberSuccessful(
        Request $request,
        string $namespace,
        Closure $callback,
        int $seconds = 10,
    ): mixed {
        $key = self::key($request, $namespace);
        if (Cache::has($key)) {
            return Cache::get($key);
        }

        $result = $callback();
        if (! $result instanceof JsonResponse || $result->isSuccessful()) {
            Cache::put($key, $result, $seconds);
        }

        return $result;
    }

    private static function key(Request $request, string $namespace): string
    {
        $query = $request->query();
        ksort($query);

        return implode(':', [
            'api-read',
            Cache::get(self::VERSION_KEY, 'initial'),
            $request->user()?->getAuthIdentifier() ?? 'guest',
            $namespace,
            hash('sha256', json_encode($query, JSON_THROW_ON_ERROR)),
        ]);
    }

    public static function invalidate(): void
    {
        Cache::forever(self::VERSION_KEY, (string) Str::uuid());
    }
}
