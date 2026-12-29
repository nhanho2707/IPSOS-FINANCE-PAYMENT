<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

/**
 * Without anything: every cancelled voucher. Otherwise a period or a list of projects.
 */
class ExportCancelledVouchersRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true;
    }

    public function rules(): array
    {
        return [
            'from_date' => 'nullable|required_with:to_date|date',
            'to_date' => 'nullable|required_with:from_date|date|after_or_equal:from_date',
            'project_ids' => 'nullable|array|prohibits:from_date,to_date',
            'project_ids.*' => 'integer|exists:projects,id',
        ];
    }
}
