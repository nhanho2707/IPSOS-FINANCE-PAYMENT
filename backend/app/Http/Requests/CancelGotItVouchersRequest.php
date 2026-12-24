<?php

namespace App\Http\Requests;

use App\Services\TransactionStatisticsService;
use Illuminate\Foundation\Http\FormRequest;

class CancelGotItVouchersRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true;
    }

    public function rules(): array
    {
        return [
            'ids' => 'required|array|max:500',
            'ids.*' => 'required|integer',
            // Today in Vietnam: the server's clock may still be on the day before.
            'cancelled_on' => 'required|date_format:Y-m-d|before_or_equal:' . now(TransactionStatisticsService::SURVEY_TIMEZONE)->toDateString(),
            'note' => 'nullable|string|max:255',
        ];
    }
}
