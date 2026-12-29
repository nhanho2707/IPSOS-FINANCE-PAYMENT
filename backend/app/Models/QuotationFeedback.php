<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class QuotationFeedback extends Model
{
    public const TYPE_FEEDBACK = 'feedback';
    public const TYPE_RESPONSE = 'response';

    protected $table = 'quotation_feedbacks';

    protected $fillable = [
        'quotation_id',
        'section',
        'type',
        'status',
        'content',
        'user_id',
        'user_name',
    ];
}
