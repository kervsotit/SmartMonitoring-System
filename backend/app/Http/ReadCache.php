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
        $cached = Cache::get($key);
        if ($cached !== null) {
            return $cached;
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

        $user = $request->user()?->getAuthIdentifier() ?? 'guest';
        $versionKey = $namespace === 'settings:show' ? self::VERSION_KEY.':settings:'.$user : self::VERSION_KEY;

        return implode(':', [
            'api-read',
            Cache::get($versionKey, 'initial'),
            $user,
            $namespace,
            hash('sha256', json_encode($query, JSON_THROW_ON_ERROR)),
        ]);
    }

    public static function invalidateSettings(Request $request): void
    {
        Cache::forever(self::VERSION_KEY.':settings:'.$request->user()->getAuthIdentifier(), (string) Str::uuid());
    }

    public static function invalidate(): void
    {
        Cache::forever(self::VERSION_KEY, (string) Str::uuid());
    }
}
