<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

class SaveQuotationRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true;
    }

    public function rules(): array
    {
        return [
            // A draft may be incomplete; the required fields are checked when it is submitted.
            'data' => 'required|array',
        ];
    }
}
