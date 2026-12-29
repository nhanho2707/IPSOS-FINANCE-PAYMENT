<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    // Left empty for a respondent imported with only a phone number and an amount.
    private const OPTIONAL = ['employee_id', 'province_id', 'location_id', 'price_level', 'email'];

    public function up(): void
    {
        Schema::table('project_respondents', function (Blueprint $table) {
            $table->unsignedInteger('gift_amount')->nullable()->comment('VND, from the import file; replaces the price table');

            // Live databases have these although no migration ever added them.
            foreach (['location_id' => 255, 'email' => 255, 'delivery_method' => 20, 'environment' => 20] as $column => $length) {
                if (!Schema::hasColumn('project_respondents', $column)) {
                    $table->string($column, $length)->nullable();
                }
            }
        });

        if (!in_array(DB::getDriverName(), ['mysql', 'mariadb'], true)) {
            return;
        }

        $types = collect(DB::select(
            'SELECT COLUMN_NAME AS name, COLUMN_TYPE AS type, IS_NULLABLE AS nullable FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?',
            ['project_respondents']
        ))->keyBy('name');

        // The exact types differ between databases (price_level is an enum with another list), so keep what is there.
        foreach (self::OPTIONAL as $column) {
            if ($types[$column]->nullable === 'NO') {
                DB::statement("ALTER TABLE project_respondents MODIFY `{$column}` {$types[$column]->type} NULL");
            }
        }

        if (str_starts_with($types['delivery_method']->type, 'enum') && !str_contains($types['delivery_method']->type, "'email'")) {
            DB::statement('ALTER TABLE project_respondents MODIFY `delivery_method` VARCHAR(20) NULL');
        }
    }

    public function down(): void
    {
        // The other columns stay optional: rows without an interviewer or province may exist by now.
        Schema::table('project_respondents', function (Blueprint $table) {
            $table->dropColumn('gift_amount');
        });
    }
};
