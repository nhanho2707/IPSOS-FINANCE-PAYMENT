<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

class LookupGotItVouchersRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true;
    }

    public function rules(): array
    {
        return [
            'codes' => 'required|array|max:500',
            'codes.*' => 'required|string|max:255',
        ];
    }
}
