<?php

namespace App\Console\Commands;

use App\Models\User;
use Closure;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Validator;
use Illuminate\Validation\Rules\Password;

class CreateUser extends Command
{
    protected $signature = 'smartsales:create-user';

    protected $description = 'Interactively create a SmartSales user in a local development database';

    public function handle(): int
    {
        if (! $this->laravel->environment('local')) {
            $this->error('This command is only available in the local environment.');

            return self::FAILURE;
        }

        if (! $this->input->isInteractive()) {
            $this->error('An interactive terminal is required to enter a hidden password.');

            return self::FAILURE;
        }

        // Resolving the connection config does not open a database connection.
        $connection = DB::connection();
        $this->line('Connection: '.$connection->getName());
        $this->line('Host: '.($connection->getConfig('host') ?: '(local file)'));
        $this->line('Database: '.$connection->getDatabaseName());

        if (! $this->confirm('Have you verified this is your local development database?')) {
            return self::FAILURE;
        }

        $identity = [
            'name' => trim((string) $this->ask('Name')),
            'email' => trim((string) $this->ask('Email')),
        ];

        $validator = Validator::make($identity, [
            'name' => ['required', 'string', 'max:255'],
            'email' => ['required', 'string', 'email', 'max:255', 'unique:users,email'],
        ]);

        if ($validator->fails()) {
            foreach ($validator->errors()->all() as $error) {
                $this->error($error);
            }

            return self::FAILURE;
        }

        // Never fall back to echoing the password if hidden input is unavailable.
        $password = $this->secret('Password (at least 12 characters)', false);
        $confirmation = $this->secret('Confirm password', false);
        $validator = Validator::make([
            'password' => $password,
            'password_confirmation' => $confirmation,
        ], [
            'password' => [
                'required', 'string', 'confirmed', Password::min(12),
                // Bcrypt only accepts up to 72 bytes, including multibyte text.
                function (string $attribute, mixed $value, Closure $fail): void {
                    if (strlen($value) > 72) {
                        $fail('The password must not exceed 72 bytes.');
                    }
                },
            ],
        ]);

        if ($validator->fails()) {
            foreach ($validator->errors()->all() as $error) {
                $this->error($error);
            }

            return self::FAILURE;
        }

        // The User model's hashed cast stores the password securely.
        User::create([...$identity, 'password' => $password]);

        $this->info('SmartSales user created.');

        return self::SUCCESS;
    }
}
