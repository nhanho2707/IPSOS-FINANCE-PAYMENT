<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('quotations', function (Blueprint $table) {
            // The form as it was when the version was submitted, so later template edits do not change it.
            $table->json('schema_snapshot')->nullable()->after('feedbacks');
            $table->timestamp('submitted_at')->nullable()->after('submitted_user_id');
        });

        $this->renumberDuplicates();

        Schema::table('quotations', function (Blueprint $table) {
            $table->unique(['project_id', 'version'], 'unique_quotations_project_version');
        });
    }

    public function down(): void
    {
        Schema::table('quotations', function (Blueprint $table) {
            // MySQL uses the unique index for the project_id foreign key, so give the key its own index first.
            $table->index('project_id', 'quotations_project_id_index');
            $table->dropUnique('unique_quotations_project_version');
            $table->dropColumn(['schema_snapshot', 'submitted_at']);
        });
    }

    /**
     * Two quick clicks could create the same version number twice. The oldest keeps the number and the
     * others move to the next free ones; no version is removed.
     */
    private function renumberDuplicates(): void
    {
        $duplicates = DB::table('quotations')
            ->select('project_id', 'version', DB::raw('MIN(id) as keep_id'))
            ->groupBy('project_id', 'version')
            ->havingRaw('COUNT(*) > 1')
            ->get();

        foreach ($duplicates as $duplicate) {
            $extraIds = DB::table('quotations')
                ->where('project_id', $duplicate->project_id)
                ->where('version', $duplicate->version)
                ->where('id', '!=', $duplicate->keep_id)
                ->orderBy('id')
                ->pluck('id');

            foreach ($extraIds as $id) {
                $next = DB::table('quotations')->where('project_id', $duplicate->project_id)->max('version') + 1;

                DB::table('quotations')->where('id', $id)->update(['version' => $next]);
                DB::table('quotation_events')->where('quotation_id', $id)->update(['version' => $next]);
                DB::table('quotation_events')->insert([
                    'project_id' => $duplicate->project_id,
                    'quotation_id' => $id,
                    'version' => $next,
                    'action' => 'renumbered',
                    'data' => json_encode(['from_version' => $duplicate->version]),
                    'created_at' => now(),
                ]);
            }
        }
    }
};
