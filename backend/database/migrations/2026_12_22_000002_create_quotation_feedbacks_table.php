<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * One row per comment instead of one JSON document per quotation, where two people commenting at
     * once overwrote each other. The old quotations.feedbacks column is copied and left untouched.
     */
    public function up(): void
    {
        Schema::create('quotation_feedbacks', function (Blueprint $table) {
            $table->id();
            $table->foreignId('quotation_id')->constrained('quotations')->cascadeOnDelete();
            $table->string('section', 100);
            $table->string('type', 20);
            $table->string('status', 20)->nullable();
            $table->text('content')->nullable();
            $table->foreignId('user_id')->nullable()->constrained('users')->nullOnDelete();
            $table->string('user_name')->nullable();
            $table->timestamps();

            $table->index(['quotation_id', 'section']);
        });

        $userIds = DB::table('users')->pluck('id')->flip();

        foreach (DB::table('quotations')->whereNotNull('feedbacks')->orderBy('id')->cursor() as $quotation) {
            foreach (json_decode($quotation->feedbacks, true) ?: [] as $section => $thread) {
                foreach ($this->entries($thread) as $entry) {
                    $at = $this->time($entry['created_at'] ?? $entry['updated_at'] ?? null) ?? $quotation->updated_at;

                    DB::table('quotation_feedbacks')->insert([
                        'quotation_id' => $quotation->id,
                        'section' => $section,
                        'type' => $entry['type'] ?? 'feedback',
                        'status' => $entry['status'] ?? null,
                        'content' => $entry['content'] ?? null,
                        'user_id' => isset($entry['user_id'], $userIds[$entry['user_id']]) ? $entry['user_id'] : null,
                        'user_name' => $entry['user_name'] ?? null,
                        'created_at' => $at,
                        'updated_at' => $at,
                    ]);
                }
            }
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('quotation_feedbacks');
    }

    /**
     * Early feedback was one object per section; newer entries were then appended to it under numeric keys.
     */
    private function entries(mixed $thread): array
    {
        if (!is_array($thread)) {
            return [];
        }

        if (array_is_list($thread)) {
            return array_filter($thread, 'is_array');
        }

        $first = isset($thread['content']) ? [array_filter($thread, 'is_string', ARRAY_FILTER_USE_KEY)] : [];
        $later = array_filter($thread, 'is_int', ARRAY_FILTER_USE_KEY);
        ksort($later);

        return array_merge($first, array_filter($later, 'is_array'));
    }

    private function time(?string $value): ?string
    {
        try {
            return $value ? Carbon::parse($value)->setTimezone(config('app.timezone'))->toDateTimeString() : null;
        } catch (\Exception) {
            return null;
        }
    }
};
