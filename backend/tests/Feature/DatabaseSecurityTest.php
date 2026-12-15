<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Tests\TestCase;

class DatabaseSecurityTest extends TestCase
{
    use RefreshDatabase;

    public function test_hardening_is_a_no_op_on_sqlite_and_can_be_rolled_back(): void
    {
        $user = User::factory()->create();
        $migration = require database_path('migrations/2026_11_02_000000_harden_laravel_database_access.php');

        $migration->up();
        $migration->down();

        $this->assertSame('sqlite', DB::connection()->getDriverName());
        $this->assertDatabaseHas('users', ['id' => $user->id]);
        $this->assertDatabaseHas('migrations', ['migration' => '2026_11_02_000000_harden_laravel_database_access']);
    }

    public function test_passwords_and_bearer_tokens_are_hashed_and_not_exposed_in_user_responses(): void
    {
        $user = User::factory()->create(['password' => 'test-only-password']);
        $this->assertTrue(Hash::check('test-only-password', $user->password));

        $response = $this->postJson('/api/login', [
            'email' => $user->email,
            'password' => 'test-only-password',
        ])->assertOk();

        $token = $response->json('data.token');
        [, $secret] = explode('|', $token, 2);
        $stored = DB::table('personal_access_tokens')->sole();
        $this->assertSame(hash('sha256', $secret), $stored->token);
        $this->assertNotSame($secret, $stored->token);

        $this->withToken($token)->getJson('/api/user')->assertOk()
            ->assertJsonMissingPath('password')
            ->assertJsonMissingPath('remember_token')
            ->assertJsonMissingPath('tokens');

        $this->travel(13)->hours();
        $this->app['auth']->forgetGuards();
        $this->withToken($token)->getJson('/api/user')->assertUnauthorized();
    }

    public function test_guests_cannot_mutate_business_data(): void
    {
        $this->postJson('/api/products', [])->assertUnauthorized();
        $this->patchJson('/api/products/1', [])->assertUnauthorized();
        $this->deleteJson('/api/products/1')->assertUnauthorized();
        $this->postJson('/api/sales', [])->assertUnauthorized();
        $this->postJson('/api/sales/1/void', [])->assertUnauthorized();
        $this->assertDatabaseCount('products', 0);
        $this->assertDatabaseCount('sales', 0);
    }
}
