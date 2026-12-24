<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        // Who put a gift on the list. Empty for survey respondents and for everything imported before this.
        Schema::table('project_respondents', function (Blueprint $table) {
            $table->unsignedBigInteger('created_by')->nullable();
            $table->unsignedBigInteger('edited_by')->nullable();
            $table->timestamp('edited_at')->nullable();
            $table->string('gift_note')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('project_respondents', function (Blueprint $table) {
            $table->dropColumn(['created_by', 'edited_by', 'edited_at', 'gift_note']);
        });
    }
};
