<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Hash;
use Laravel\Sanctum\PersonalAccessToken;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\TestCase;

class AuthApiTest extends TestCase
{
    use RefreshDatabase;

    public function test_valid_login_returns_a_hashed_expiring_token_and_the_existing_contract(): void
    {
        $this->freezeSecond();
        $user = User::factory()->create(['password' => 'test-only-password']);

        $response = $this->postJson('/api/login', [
            'email' => $user->email, 'password' => 'test-only-password',
        ])->assertOk();

        $response->assertExactJson(['data' => [
            'token' => $response->json('data.token'),
            'token_type' => 'Bearer',
            'expires_at' => now()->addHours(12)->toIso8601String(),
            'user' => ['id' => $user->id, 'name' => $user->name, 'email' => $user->email],
        ]]);
        $this->assertTrue($response->headers->hasCacheControlDirective('no-store'));

        $stored = PersonalAccessToken::findToken($response->json('data.token'));
        $this->assertNotNull($stored);
        $this->assertTrue($stored->tokenable->is($user));
        $this->assertTrue($stored->expires_at->equalTo(now()->addHours(12)));
        [, $secret] = explode('|', $response->json('data.token'), 2);
        $this->assertSame(hash('sha256', $secret), $stored->token);
        $this->assertDatabaseCount('personal_access_tokens', 1);

        $profile = $this->withToken($response->json('data.token'))->getJson('/api/user')
            ->assertOk()->assertExactJson($user->fresh()->toArray())
            ->assertJsonMissingPath('password')->assertJsonMissingPath('remember_token')
            ->assertJsonMissingPath('tokens');
        $this->assertTrue($profile->headers->hasCacheControlDirective('no-store'));
    }

    public function test_invalid_password_and_unknown_email_return_the_same_error(): void
    {
        $user = User::factory()->create(['password' => 'test-only-password']);

        foreach ([$user->email, 'unknown@example.com'] as $email) {
            $this->postJson('/api/login', ['email' => $email, 'password' => 'incorrect'])
                ->assertUnauthorized()
                ->assertExactJson(['message' => 'The provided credentials are incorrect.']);
        }

        $this->assertDatabaseCount('personal_access_tokens', 0);
    }

    public function test_login_validates_input_as_json_even_without_an_accept_header(): void
    {
        $this->post('/api/login', [])->assertUnprocessable()->assertJsonValidationErrors(['email', 'password']);
        $this->postJson('/api/login', ['email' => ['invalid'], 'password' => ['invalid']])
            ->assertUnprocessable()->assertJsonValidationErrors(['email', 'password']);
        $this->postJson('/api/login', ['email' => 'invalid-email', 'password' => 'test-only-password'])
            ->assertUnprocessable()->assertJsonValidationErrors('email');
        $this->assertDatabaseCount('personal_access_tokens', 0);
    }

    public function test_login_is_rate_limited(): void
    {
        for ($attempt = 0; $attempt < 5; $attempt++) {
            $this->postJson('/api/login', ['email' => 'unknown@example.com', 'password' => 'incorrect'])
                ->assertUnauthorized();
        }

        $this->postJson('/api/login', ['email' => 'unknown@example.com', 'password' => 'incorrect'])
            ->assertTooManyRequests()->assertHeader('Retry-After');
        $this->assertDatabaseCount('personal_access_tokens', 0);
    }

    public function test_successful_login_rehashes_an_outdated_password(): void
    {
        $user = User::factory()->create(['password' => 'test-only-password']);
        $oldHash = $user->password;
        Hash::driver()->setRounds(5);

        $this->postJson('/api/login', ['email' => $user->email, 'password' => 'test-only-password'])->assertOk();

        $this->assertNotSame($oldHash, $user->fresh()->password);
        $this->assertTrue(Hash::check('test-only-password', $user->fresh()->password));
        $this->assertFalse(Hash::needsRehash($user->fresh()->password));
    }

    #[DataProvider('protectedRoutes')]
    public function test_protected_endpoints_reject_guests_without_an_accept_header(string $method, string $uri): void
    {
        $this->call($method, $uri)->assertUnauthorized()
            ->assertHeader('Content-Type', 'application/json')
            ->assertExactJson(['message' => 'Unauthenticated.']);
    }

    public static function protectedRoutes(): array
    {
        return [
            ['POST', '/api/logout'],
            ['GET', '/api/user'],
            ['GET', '/api/products'],
            ['POST', '/api/products'],
            ['GET', '/api/products/1'],
            ['PUT', '/api/products/1'],
            ['PATCH', '/api/products/1'],
            ['DELETE', '/api/products/1'],
            ['GET', '/api/sales'],
            ['POST', '/api/sales'],
            ['GET', '/api/sales/1'],
            ['POST', '/api/sales/1/void'],
            ['GET', '/api/dashboard/summary'],
            ['GET', '/api/dashboard/sales-performance'],
            ['GET', '/api/dashboard/top-products'],
            ['GET', '/api/dashboard/forecast'],
            ['GET', '/api/dashboard/recent-sales'],
        ];
    }

    public function test_logout_revokes_only_the_current_token_and_it_cannot_be_reused(): void
    {
        $user = User::factory()->create(['password' => 'test-only-password']);
        $tokens = [];

        for ($login = 0; $login < 2; $login++) {
            $tokens[] = $this->postJson('/api/login', [
                'email' => $user->email, 'password' => 'test-only-password',
            ])->assertOk()->json('data.token');
        }

        $this->assertNotSame($tokens[0], $tokens[1]);
        $this->withToken($tokens[0])->getJson('/api/user')->assertOk();
        // Laravel's test client reuses the application; real requests resolve fresh guards.
        $this->app['auth']->forgetGuards();
        $this->withToken($tokens[0])->postJson('/api/logout')->assertOk()
            ->assertExactJson(['message' => 'Logged out successfully.']);

        $this->assertNull(PersonalAccessToken::findToken($tokens[0]));
        $this->assertDatabaseCount('personal_access_tokens', 1);
        $this->app['auth']->forgetGuards();
        $this->withToken($tokens[0])->getJson('/api/user')->assertUnauthorized();
        $this->app['auth']->forgetGuards();
        $this->withToken($tokens[0])->postJson('/api/logout')->assertUnauthorized();
        $this->app['auth']->forgetGuards();
        $this->withToken($tokens[1])->getJson('/api/user')->assertOk()->assertJsonPath('id', $user->id);
    }

    public function test_tokens_are_rejected_after_the_advertised_expiration(): void
    {
        $this->freezeSecond();
        $user = User::factory()->create(['password' => 'test-only-password']);
        $login = $this->postJson('/api/login', [
            'email' => $user->email, 'password' => 'test-only-password',
        ])->assertOk();
        $token = $login->json('data.token');
        $expiresAt = PersonalAccessToken::findToken($token)->expires_at;

        $this->travelTo($expiresAt->copy()->subSecond());
        $this->withToken($token)->getJson('/api/user')->assertOk();
        $this->travelTo($expiresAt->copy()->addSecond());
        $this->app['auth']->forgetGuards();
        $this->withToken($token)->getJson('/api/user')->assertUnauthorized();
        $this->app['auth']->forgetGuards();
        $this->withToken($token)->postJson('/api/logout')->assertUnauthorized();

        // Expiration is enforced even before a pruning job removes the row.
        $this->assertDatabaseCount('personal_access_tokens', 1);
    }

    public function test_tampered_and_malformed_tokens_are_rejected(): void
    {
        $user = User::factory()->create();
        $token = $user->createToken('test', ['*'], now()->addHours(12))->plainTextToken;

        foreach (['invalid', '999999|unknown', $token.'tampered'] as $invalidToken) {
            $this->app['auth']->forgetGuards();
            $this->withToken($invalidToken)->getJson('/api/user')->assertUnauthorized();
            $this->app['auth']->forgetGuards();
            $this->withToken($invalidToken)->postJson('/api/logout')->assertUnauthorized();
        }

        $this->assertNotNull(PersonalAccessToken::findToken($token));
    }

    public function test_registration_is_not_publicly_available(): void
    {
        $this->postJson('/api/register', [
            'name' => 'Uninvited', 'email' => 'uninvited@example.com', 'password' => 'test-only-password',
        ])->assertNotFound();
        $this->assertDatabaseCount('users', 0);
    }
}
