<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    private const TABLES = ['suppliers', 'purchase_orders', 'purchase_order_items', 'purchase_receipts'];

    public function up(): void
    {
        Schema::create('suppliers', function (Blueprint $table) {
            $table->id();
            $table->string('name', 150)->unique();
            $table->string('contact', 120)->nullable();
            $table->string('phone', 40)->nullable();
            $table->string('email')->nullable();
            $table->boolean('is_active')->default(true);
            $table->timestamps();
        });
        Schema::create('purchase_orders', function (Blueprint $table) {
            $table->id();
            $table->foreignId('supplier_id')->constrained()->restrictOnDelete();
            $table->string('supplier_name', 150);
            $table->foreignId('created_by')->constrained('users')->restrictOnDelete();
            $table->string('status', 20)->default('draft')->index();
            $table->unsignedInteger('version')->default(1);
            $table->date('expected_on')->nullable();
            $table->string('notes', 500)->nullable();
            $table->unsignedBigInteger('total_cents');
            $table->timestamp('placed_at')->nullable();
            $table->timestamp('cancelled_at')->nullable();
            $table->timestamps();
            $table->index(['supplier_id', 'status']);
        });
        Schema::create('purchase_order_items', function (Blueprint $table) {
            $table->id();
            $table->foreignId('purchase_order_id')->constrained()->restrictOnDelete();
            $table->foreignId('product_id')->constrained()->restrictOnDelete();
            $table->string('product_name');
            $table->string('sku');
            $table->unsignedInteger('quantity');
            $table->unsignedInteger('received')->default(0);
            $table->unsignedBigInteger('unit_cost_cents');
            $table->timestamps();
            $table->unique(['purchase_order_id', 'product_id']);
        });
        Schema::create('purchase_receipts', function (Blueprint $table) {
            $table->id();
            $table->foreignId('purchase_order_id')->constrained()->restrictOnDelete();
            $table->foreignId('received_by')->constrained('users')->restrictOnDelete();
            $table->string('reference', 80);
            $table->json('items');
            $table->timestamps();
            $table->unique(['purchase_order_id', 'reference']);
        });

        if (DB::getDriverName() === 'pgsql') {
            foreach (self::TABLES as $name) {
                DB::statement("ALTER TABLE public.{$name} ENABLE ROW LEVEL SECURITY");
                DB::statement("REVOKE ALL ON TABLE public.{$name} FROM PUBLIC");
                DB::statement("REVOKE ALL ON SEQUENCE public.{$name}_id_seq FROM PUBLIC");
                foreach (['anon', 'authenticated'] as $role) {
                    if (DB::table('pg_roles')->where('rolname', $role)->exists()) {
                        DB::statement("REVOKE ALL ON TABLE public.{$name} FROM {$role}");
                        DB::statement("REVOKE ALL ON SEQUENCE public.{$name}_id_seq FROM {$role}");
                    }
                }
            }
        }
    }

    public function down(): void
    {
        foreach (array_reverse(self::TABLES) as $name) {
            Schema::dropIfExists($name);
        }
    }
};
