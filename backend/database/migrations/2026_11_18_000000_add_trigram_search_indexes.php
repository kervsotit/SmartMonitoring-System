<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

return new class extends Migration
{
    public function up(): void
    {
        if (DB::connection()->getDriverName() !== 'pgsql') {
            return;
        }

        DB::unprepared('CREATE EXTENSION IF NOT EXISTS pg_trgm');
        DB::unprepared('CREATE INDEX IF NOT EXISTS products_name_trgm_index ON products USING GIN (LOWER(name) gin_trgm_ops)');
        DB::unprepared('CREATE INDEX IF NOT EXISTS products_sku_trgm_index ON products USING GIN (LOWER(sku) gin_trgm_ops)');
        DB::unprepared('CREATE INDEX IF NOT EXISTS sales_reference_trgm_index ON sales USING GIN (LOWER(reference) gin_trgm_ops)');
    }

    public function down(): void
    {
        if (DB::connection()->getDriverName() !== 'pgsql') {
            return;
        }

        DB::unprepared('DROP INDEX IF EXISTS sales_reference_trgm_index');
        DB::unprepared('DROP INDEX IF EXISTS products_sku_trgm_index');
        DB::unprepared('DROP INDEX IF EXISTS products_name_trgm_index');
    }
};
