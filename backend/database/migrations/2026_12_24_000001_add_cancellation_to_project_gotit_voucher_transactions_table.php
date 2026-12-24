<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        // Empty on vouchers that were marked in the database before this: those only have the text in voucher_status.
        Schema::table('project_gotit_voucher_transactions', function (Blueprint $table) {
            $table->date('cancelled_on')->nullable();
            $table->unsignedBigInteger('cancelled_by')->nullable();
            $table->string('cancel_note')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('project_gotit_voucher_transactions', function (Blueprint $table) {
            $table->dropColumn(['cancelled_on', 'cancelled_by', 'cancel_note']);
        });
    }
};
