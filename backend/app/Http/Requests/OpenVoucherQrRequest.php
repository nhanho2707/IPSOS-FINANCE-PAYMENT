<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

class OpenVoucherQrRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true;
    }

    public function rules(): array
    {
        // Whether a reason is needed depends on the history of the voucher: see VoucherQrAccess.
        return [
            'reason' => 'nullable|string|max:255',
        ];
    }
}
