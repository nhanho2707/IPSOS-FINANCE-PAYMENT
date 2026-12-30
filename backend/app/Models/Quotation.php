<?php

namespace App\Models;

use App\Services\QuotationTemplateService;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

class Quotation extends Model
{
    use HasFactory;

    public const STATUS_DRAFT = 'draft';
    public const STATUS_SUBMITTED = 'submitted';
    public const STATUS_FM_CONFIRMED = 'fm_confirmed';
    public const STATUS_APPROVED = 'approved';
    public const STATUS_REJECTED = 'rejected';

    // No step leads to "rejected" today; versions that already carry it are edited and submitted like drafts.
    public const EDITABLE_STATUSES = [self::STATUS_DRAFT, self::STATUS_REJECTED];

    protected $table = 'quotations';

    protected $fillable = [
        'project_id',
        'data',
        'schema_snapshot',
        'version',
        'status',
        'created_user_id',
        'updated_user_id',
        'submitted_user_id',
        'submitted_at',
        'approved_user_id',
        'approved_at',
        'fm_confirmed_user_id',
        'fm_confirmed_at',
    ];

    protected $casts = [
        'data' => 'array',
        'schema_snapshot' => 'array',
        'submitted_at' => 'datetime',
    ];

    /**
     * Every new version starts here. Locking the project row makes simultaneous requests take turns, so
     * each gets its own number; the unique index is the safety net.
     */
    public static function startVersion(Project $project, array $data, int $userId, ?self $copiedFrom = null): self
    {
        return DB::transaction(function () use ($project, $data, $userId, $copiedFrom) {
            Project::whereKey($project->id)->lockForUpdate()->first();

            $quotation = $project->quotations()->create([
                'data' => $data,
                'version' => ($project->quotations()->max('version') ?? 0) + 1,
                'status' => self::STATUS_DRAFT,
                'created_user_id' => $userId,
            ]);

            $quotation->recordEvent('created', $userId, [
                'to_status' => self::STATUS_DRAFT,
                'data' => $copiedFrom ? ['from_version' => $copiedFrom->version] : null,
            ]);

            return $quotation;
        });
    }

    public function recordEvent(string $action, int $userId, array $details = []): QuotationEvent
    {
        return QuotationEvent::create($details + [
            'project_id' => $this->project_id,
            'quotation_id' => $this->id,
            'version' => $this->version,
            'action' => $action,
            'user_id' => $userId,
        ]);
    }

    public function isEditable(): bool
    {
        return in_array($this->status, self::EDITABLE_STATUSES, true);
    }

    /**
     * The form as it is shown and copied. On approval the project took its code and name from this version, so
     * what was changed in the project settings since then replaces what was approved, which stays stored.
     */
    public function currentData(): array
    {
        $data = $this->data ?? [];

        if ($this->status !== self::STATUS_APPROVED) {
            return $data;
        }

        $data = QuotationTemplateService::withSectionValue($data, 'project_information', 'internal_code', $this->project->internal_code);

        return QuotationTemplateService::withSectionValue($data, 'project_information', 'project_name', $this->project->project_name);
    }

    /**
     * Sections whose last comment is still a question from the Field Manager.
     */
    public function sectionsAwaitingResponse(): Collection
    {
        return $this->feedbackEntries()->get()
            ->groupBy('section')
            ->filter(fn (Collection $thread) => $thread->last()->type === QuotationFeedback::TYPE_FEEDBACK)
            ->keys();
    }

    public function feedbackEntries(): HasMany
    {
        return $this->hasMany(QuotationFeedback::class)->orderBy('id');
    }

    public function project()
    {
        return $this->belongsTo(Project::class);
    }

    public function operations()
    {
        return $this->hasOne(Operations::class);
    }

    public function creator()
    {
        return $this->belongsTo(User::class, 'created_user_id');
    }

    public function submittor()
    {
        return $this->belongsTo(User::class, 'submitted_user_id');
    }

    public function approver()
    {
        return $this->belongsTo(User::class, 'approved_user_id');
    }

    public function fmConfirmer()
    {
        return $this->belongsTo(User::class, 'fm_confirmed_user_id');
    }
}
