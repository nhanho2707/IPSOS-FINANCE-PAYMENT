<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * One time somebody opened a voucher as a QR code, or tried to. Written by VoucherQrAccess only, never changed.
 */
class VoucherQrView extends Model
{
    public const UPDATED_AT = null;

    public const SHOWN = 'shown';
    public const BLOCKED = 'blocked';

    protected $fillable = [
        'voucher_transaction_id',
        'user_id',
        'result',
        'reason',
        'ip_address',
    ];

    public function scopeShown(Builder $query): Builder
    {
        return $query->where('result', self::SHOWN);
    }

    public function voucher(): BelongsTo
    {
        return $this->belongsTo(ProjectGotItVoucherTransaction::class, 'voucher_transaction_id');
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }
}
