<?php

namespace App\Models;

use App\Services\QuotationNotifier;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class QuotationEvent extends Model
{
    public const UPDATED_AT = null;

    protected $table = 'quotation_events';

    protected $fillable = [
        'project_id',
        'quotation_id',
        'version',
        'action',
        'from_status',
        'to_status',
        'user_id',
        'note',
        'data',
    ];

    protected $casts = [
        'data' => 'array',
    ];

    protected static function booted(): void
    {
        static::created(fn (self $event) => app(QuotationNotifier::class)->notify($event));
    }

    public function project(): BelongsTo
    {
        return $this->belongsTo(Project::class);
    }

    public function quotation(): BelongsTo
    {
        return $this->belongsTo(Quotation::class);
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }
}
