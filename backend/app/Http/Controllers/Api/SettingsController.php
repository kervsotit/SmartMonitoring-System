<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Http\ReadCache;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

class SettingsController extends Controller
{
    private function defaults(): array
    {
        return [
            'business' => [
                'name' => 'BrightCorner Market',
                'type' => 'Grocery & general retail',
                'street_address' => '128 Main Street',
                'city' => 'Portland, OR 97204',
                'phone' => '(503) 555-0148',
            ],
            'notifications' => [
                'daily_sales_summary' => true,
                'low_stock_alerts' => true,
                'weekly_forecast_summary' => true,
                'monthly_report_ready' => false,
            ],
            'preferences' => [
                'currency' => 'USD',
                'date_format' => 'MMM d, yyyy',
                'week_starts_on' => 'monday',
            ],
        ];
    }

    private function settingsFor(Request $request): array
    {
        $stored = DB::table('user_settings')
            ->where('user_id', $request->user()->id)
            ->value('settings');
        $savedSettings = is_string($stored) ? json_decode($stored, true) : [];
        $savedSettings = is_array($savedSettings) ? $savedSettings : [];
        $defaults = $this->defaults();

        foreach ($defaults as $group => $values) {
            $defaults[$group] = array_merge($values, $savedSettings[$group] ?? []);
        }

        return [
            ...$defaults,
            'account' => [
                'id' => $request->user()->id,
                'name' => $request->user()->name,
                'email' => $request->user()->email,
                'role' => 'Owner',
            ],
        ];
    }

    public function show(Request $request): JsonResponse
    {
        $settings = ReadCache::remember(
            $request,
            'settings:show',
            fn (): array => $this->settingsFor($request),
        );

        return response()->json([
            'data' => $settings,
        ])->header('Cache-Control', 'no-store');
    }

    public function update(Request $request): JsonResponse
    {
        $user = $request->user();
        $validated = $request->validate([
            'account' => ['required', 'array'],
            'account.name' => ['required', 'string', 'max:255'],
            'account.email' => [
                'required',
                'string',
                'email',
                'max:255',
                Rule::unique('users', 'email')->ignore($user->id),
            ],
            'account.current_password' => ['nullable', 'string', 'required_with:account.new_password'],
            'account.new_password' => ['nullable', 'string', 'min:8', 'confirmed'],
            'business' => ['required', 'array'],
            'business.name' => ['required', 'string', 'max:150'],
            'business.type' => ['required', 'string', 'max:100'],
            'business.street_address' => ['nullable', 'string', 'max:255'],
            'business.city' => ['nullable', 'string', 'max:150'],
            'business.phone' => ['nullable', 'string', 'max:50'],
            'notifications' => ['required', 'array'],
            'notifications.daily_sales_summary' => ['required', 'boolean'],
            'notifications.low_stock_alerts' => ['required', 'boolean'],
            'notifications.weekly_forecast_summary' => ['required', 'boolean'],
            'notifications.monthly_report_ready' => ['required', 'boolean'],
            'preferences' => ['required', 'array'],
            'preferences.currency' => ['required', 'string', 'in:USD,PHP,EUR'],
            'preferences.date_format' => ['required', 'string', Rule::in(['MMM d, yyyy', 'd MMM yyyy', 'yyyy-MM-dd'])],
            'preferences.week_starts_on' => ['required', 'string', 'in:monday,sunday'],
        ]);

        if (
            ! empty($validated['account']['new_password'])
            && ! Hash::check($validated['account']['current_password'], $user->password)
        ) {
            throw ValidationException::withMessages([
                'account.current_password' => ['The current password is incorrect.'],
            ]);
        }

        DB::transaction(function () use ($user, $validated) {
            $user->name = $validated['account']['name'];
            $user->email = $validated['account']['email'];

            if (! empty($validated['account']['new_password'])) {
                $user->password = $validated['account']['new_password'];
            }

            $user->save();

            $settings = [
                'business' => $validated['business'],
                'notifications' => $validated['notifications'],
                'preferences' => $validated['preferences'],
            ];

            DB::table('user_settings')->updateOrInsert(
                ['user_id' => $user->id],
                [
                    'settings' => json_encode($settings, JSON_THROW_ON_ERROR),
                    'updated_at' => now(),
                ],
            );
        });

        ReadCache::invalidateSettings($request);

        return response()->json([
            'data' => $this->settingsFor($request),
            'message' => 'Settings saved successfully.',
        ])->header('Cache-Control', 'no-store');
    }
}
