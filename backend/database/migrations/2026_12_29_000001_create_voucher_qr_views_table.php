<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        // Who opened which voucher as a QR code. The link itself is never copied here.
        Schema::create('voucher_qr_views', function (Blueprint $table) {
            $table->id();
            // Restricted, not cascading: deleting a respondent must not take the history of their voucher along.
            $table->foreignId('voucher_transaction_id')->constrained('project_gotit_voucher_transactions')->restrictOnDelete();
            $table->foreignId('user_id')->constrained('users')->restrictOnDelete();
            $table->string('result', 20);
            $table->string('reason')->nullable();
            $table->string('ip_address', 45)->nullable();
            $table->timestamp('created_at')->nullable();

            $table->index(['voucher_transaction_id', 'created_at']);
            $table->index(['user_id', 'created_at']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('voucher_qr_views');
    }
};
