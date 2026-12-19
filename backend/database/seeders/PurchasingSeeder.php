<?php

namespace Database\Seeders;

use App\Models\Product;
use App\Models\PurchaseOrder;
use App\Models\PurchaseOrderItem;
use App\Models\Supplier;
use App\Models\User;
use Illuminate\Database\Seeder;
use Illuminate\Support\Facades\DB;

class PurchasingSeeder extends Seeder
{
    public function run(): void
    {
        if (! app()->environment('local', 'testing')) {
            throw new \RuntimeException('Demo purchasing data is only for local testing.');
        }
        DB::transaction(function (): void {
            $supplier = Supplier::factory()->create();
            $order = PurchaseOrder::factory()->for($supplier)->create([
                'created_by' => User::query()->firstOrFail()->id,
                'total_cents' => 5000,
            ]);
            PurchaseOrderItem::factory()->for($order)->for(Product::factory()->create())->create();
        });
    }
}
