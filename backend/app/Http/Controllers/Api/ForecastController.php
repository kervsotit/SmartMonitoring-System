<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Http\ReadCache;
use App\Models\Sale;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Http;
use Illuminate\Validation\Rule;

class ForecastController extends Controller
{
    public function show(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'horizon' => ['sometimes', 'integer', Rule::in([7, 30, 90])],
        ]);
        $horizon = (int) ($validated['horizon'] ?? 30);
        $result = ReadCache::rememberSuccessful(
            $request,
            "forecast:darts:{$horizon}",
            function () use ($horizon): array|JsonResponse {
                $forecastUrl = rtrim((string) config('services.darts_forecast.url'), '/');
                $forecastKey = (string) config('services.darts_forecast.key');

                if ($forecastUrl === '' || $forecastKey === '') {
                    return response()->json([
                        'message' => 'The forecasting service is not configured.',
                    ], 503);
                }

                $end = now()->subDay()->endOfDay();
                $start = $end->copy()->startOfDay()->subDays(89);
                $salesByDate = Sale::completed()
                    ->whereBetween('created_at', [$start, $end])
                    ->selectRaw('DATE(created_at) as sale_date, SUM(total) as sales')
                    ->groupBy('sale_date')
                    ->orderBy('sale_date')
                    ->get()
                    ->keyBy('sale_date');

                $history = [];
                for ($index = 0; $index < 90; $index++) {
                    $date = $start->copy()->addDays($index)->toDateString();
                    $history[] = [
                        'date' => $date,
                        'sales' => (float) ($salesByDate->get($date)->sales ?? 0),
                    ];
                }

                $firstSale = collect($history)->first(fn (array $point): bool => $point['sales'] > 0);
                if ($firstSale !== null) {
                    $history = array_values(array_filter(
                        $history,
                        fn (array $point): bool => $point['date'] >= $firstSale['date']
                    ));
                }

                try {
                    $response = Http::acceptJson()
                        ->connectTimeout(3)
                        ->timeout(25)
                        ->withHeader('X-Forecast-Token', $forecastKey)
                        ->post("{$forecastUrl}/forecast", [
                            'history' => $history,
                            'horizon' => $horizon,
                        ]);
                } catch (ConnectionException) {
                    return response()->json([
                        'message' => 'The forecasting service is unavailable.',
                    ], 503);
                }

                $forecastData = $response->json('data');
                if (! $response->successful() || ! is_array($forecastData) || ! isset($forecastData['forecast'])) {
                    return response()->json([
                        'message' => 'The forecasting service could not create a forecast.',
                    ], 502);
                }

                return [
                    ...$forecastData,
                    'history' => $history,
                ];
            },
            60,
        );

        if ($result instanceof JsonResponse) {
            return $result;
        }

        return response()->json(['data' => $result]);
    }
}
