<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Hash;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\TestCase;

class CreateUserCommandTest extends TestCase
{
    use RefreshDatabase;

    public function test_command_creates_a_user_that_can_log_in(): void
    {
        // Only change the environment label; the connection remains SQLite :memory:.
        $this->app['env'] = 'local';

        $this->artisan('smartsales:create-user')
            ->expectsOutput('Database: :memory:')
            ->expectsConfirmation('Have you verified this is your local development database?', 'yes')
            ->expectsQuestion('Name', 'Store Owner')
            ->expectsQuestion('Email', 'owner@example.com')
            ->expectsQuestion('Password (at least 12 characters)', 'test-only-long-password')
            ->expectsQuestion('Confirm password', 'test-only-long-password')
            ->doesntExpectOutputToContain('test-only-long-password')
            ->expectsOutput('SmartSales user created.')
            ->assertSuccessful();

        $user = User::sole();
        $this->assertTrue(Hash::check('test-only-long-password', $user->password));
        $this->assertNull($user->email_verified_at);
        $this->assertDatabaseCount('personal_access_tokens', 0);
        $this->postJson('/api/login', [
            'email' => 'owner@example.com', 'password' => 'test-only-long-password',
        ])->assertOk();
    }

    public function test_command_refuses_a_non_local_environment(): void
    {
        $this->app['env'] = 'production';
        $this->artisan('smartsales:create-user')
            ->expectsOutput('This command is only available in the local environment.')
            ->assertFailed();
        $this->assertDatabaseCount('users', 0);
    }

    public function test_command_refuses_noninteractive_input(): void
    {
        $this->app['env'] = 'local';
        $this->artisan('smartsales:create-user', ['--no-interaction' => true])
            ->expectsOutput('An interactive terminal is required to enter a hidden password.')
            ->assertFailed();
        $this->assertDatabaseCount('users', 0);
    }

    public function test_declining_the_database_confirmation_does_not_create_a_user(): void
    {
        $this->app['env'] = 'local';
        $this->artisan('smartsales:create-user')
            ->expectsConfirmation('Have you verified this is your local development database?', 'no')
            ->assertFailed();
        $this->assertDatabaseCount('users', 0);
    }

    public function test_duplicate_email_does_not_overwrite_an_existing_account(): void
    {
        $this->app['env'] = 'local';
        $user = User::factory()->create(['email' => 'owner@example.com']);
        $original = $user->fresh()->getAttributes();

        $this->artisan('smartsales:create-user')
            ->expectsConfirmation('Have you verified this is your local development database?', 'yes')
            ->expectsQuestion('Name', 'Replacement')
            ->expectsQuestion('Email', $user->email)
            ->expectsOutput('The email has already been taken.')
            ->assertFailed();

        $this->assertDatabaseCount('users', 1);
        $this->assertSame($original, $user->fresh()->getAttributes());
    }

    public function test_invalid_identity_is_rejected_before_asking_for_a_password(): void
    {
        $this->app['env'] = 'local';
        $this->artisan('smartsales:create-user')
            ->expectsConfirmation('Have you verified this is your local development database?', 'yes')
            ->expectsQuestion('Name', '')
            ->expectsQuestion('Email', 'invalid-email')
            ->assertFailed();
        $this->assertDatabaseCount('users', 0);
    }

    #[DataProvider('invalidPasswords')]
    public function test_invalid_passwords_do_not_create_a_user(string $password, string $confirmation): void
    {
        $this->app['env'] = 'local';
        $this->artisan('smartsales:create-user')
            ->expectsConfirmation('Have you verified this is your local development database?', 'yes')
            ->expectsQuestion('Name', 'Store Owner')
            ->expectsQuestion('Email', 'owner@example.com')
            ->expectsQuestion('Password (at least 12 characters)', $password)
            ->expectsQuestion('Confirm password', $confirmation)
            ->assertFailed();
        $this->assertDatabaseCount('users', 0);
    }

    public static function invalidPasswords(): array
    {
        return [
            'empty' => ['', ''],
            'short' => ['short', 'short'],
            'mismatch' => ['test-only-long-password', 'different-long-password'],
            'too many bytes' => [str_repeat('é', 37), str_repeat('é', 37)],
        ];
    }

    public function test_seeding_never_creates_default_credentials(): void
    {
        $this->seed();
        $this->seed();
        $this->assertDatabaseCount('users', 0);
    }
}
