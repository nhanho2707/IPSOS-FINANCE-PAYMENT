<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

/**
 * One respondent of the Gifts page, checked like a row of an import file.
 */
class UpdateGiftRespondentRequest extends FormRequest
{
    private const FIELDS = ['phone_number', 'gift_amount', 'channel', 'delivery_method', 'email', 'note'];

    public function authorize(): bool
    {
        return true;
    }

    protected function prepareForValidation(): void
    {
        // An import file has the amount in its price level column.
        $row = ImportProjectRespondentsRequest::cleanRow(['price_level' => $this->input('gift_amount')] + $this->all());

        $this->replace(array_intersect_key($row, array_flip(self::FIELDS)));
    }

    public function rules(): array
    {
        return ['gift_amount' => array_merge(['required'], ImportProjectRespondentsRequest::amountRules())]
            + array_intersect_key(ImportProjectRespondentsRequest::rowRules(), array_flip(self::FIELDS));
    }
}
