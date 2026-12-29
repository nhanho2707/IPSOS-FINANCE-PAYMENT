<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('quotation_events', function (Blueprint $table) {
            $table->id();
            $table->foreignId('project_id')->constrained('projects')->cascadeOnDelete();
            // The history outlives a deleted draft, so the version number is kept next to the link.
            $table->foreignId('quotation_id')->nullable()->constrained('quotations')->nullOnDelete();
            $table->integer('version');
            $table->string('action', 40);
            $table->string('from_status', 20)->nullable();
            $table->string('to_status', 20)->nullable();
            $table->foreignId('user_id')->nullable()->constrained('users')->nullOnDelete();
            $table->text('note')->nullable();
            $table->json('data')->nullable();
            $table->timestamp('created_at')->nullable();

            $table->index(['project_id', 'created_at']);
        });

        // Only the steps whose time was stored can be rebuilt; when a version was submitted or withdrawn was never kept.
        foreach (DB::table('quotations')->orderBy('id')->cursor() as $quotation) {
            $steps = [
                ['created', null, 'draft', $quotation->created_user_id, $quotation->created_at],
                ['fm_confirmed', 'submitted', 'fm_confirmed', $quotation->fm_confirmed_user_id, $quotation->fm_confirmed_at],
                ['approved', 'fm_confirmed', 'approved', $quotation->approved_user_id, $quotation->approved_at],
            ];

            foreach ($steps as [$action, $from, $to, $userId, $at]) {
                if (!$at) {
                    continue;
                }

                DB::table('quotation_events')->insert([
                    'project_id' => $quotation->project_id,
                    'quotation_id' => $quotation->id,
                    'version' => $quotation->version,
                    'action' => $action,
                    'from_status' => $from,
                    'to_status' => $to,
                    'user_id' => $userId,
                    'created_at' => $at,
                ]);
            }
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('quotation_events');
    }
};
