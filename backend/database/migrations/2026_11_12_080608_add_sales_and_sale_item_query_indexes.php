<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Run the migrations.
     */
    public function up(): void
    {
        Schema::table('sales', function (Blueprint $table) {
            $table->index(['status', 'created_at'], 'sales_status_created_at_index');
            $table->index(['created_at', 'id'], 'sales_created_at_id_index');
        });

        Schema::table('sale_items', function (Blueprint $table) {
            $table->index('sale_id', 'sale_items_sale_id_index');
            $table->index('product_id', 'sale_items_product_id_index');
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::table('sale_items', function (Blueprint $table) {
            $table->dropIndex('sale_items_sale_id_index');
            $table->dropIndex('sale_items_product_id_index');
        });

        Schema::table('sales', function (Blueprint $table) {
            $table->dropIndex('sales_status_created_at_index');
            $table->dropIndex('sales_created_at_id_index');
        });
    }
};
