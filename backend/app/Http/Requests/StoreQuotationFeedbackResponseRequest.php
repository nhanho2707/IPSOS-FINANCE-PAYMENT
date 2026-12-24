<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

class StoreQuotationFeedbackResponseRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true;
    }

    public function rules(): array
    {
        return [
            'section' => 'required|string|max:100',
            'status' => 'required|in:resolved,rejected',
            'content' => 'nullable|string|max:2000',
        ];
    }
}
