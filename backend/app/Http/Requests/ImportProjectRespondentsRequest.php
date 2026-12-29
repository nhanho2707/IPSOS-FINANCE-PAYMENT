<?php

namespace App\Http\Requests;

use App\Models\ProjectRespondent;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

/**
 * Respondents who get their gift later. A row needs a phone number, a channel and either an amount in VND or a
 * price level of the project's price table; the ids are filled in when they are empty.
 */
class ImportProjectRespondentsRequest extends FormRequest
{
    private const COLUMNS = [
        'instance_id', 'shell_chainid', 'location_id', 'province_name', 'employee_id', 'respondent_phone_number',
        'phone_number', 'email', 'price_level', 'channel', 'delivery_method', 'note',
    ];

    public function authorize(): bool
    {
        return true;
    }

    protected function prepareForValidation(): void
    {
        $rows = $this->input('project_respondents');

        if (is_array($rows)) {
            $this->merge(['project_respondents' => array_map(fn ($row) => is_array($row) ? self::cleanRow($row) : $row, $rows)]);
        }
    }

    public function rules(): array
    {
        return ['project_respondents' => 'required|array'] + self::rowRules('project_respondents.*.');
    }

    public static function rowRules(string $prefix = ''): array
    {
        $rules = [
            'instance_id' => 'nullable|string|max:100',
            'shell_chainid' => 'nullable|string|max:100',
            'location_id' => 'nullable|string|max:255',
            'province_name' => 'nullable|string|max:255',
            'employee_id' => 'nullable|string|max:255',
            'respondent_phone_number' => 'nullable|string|max:20',
            'phone_number' => ['required', 'string', 'regex:/^0\d{9,10}$/'],
            'email' => 'nullable|string|email|max:255',
            'price_level' => ['nullable', 'string', 'regex:/^(main|boosters?|none?)(_\d+)?$/'],
            'gift_amount' => array_merge(["required_without:{$prefix}price_level", 'nullable'], self::amountRules()),
            'channel' => ['required', 'string', Rule::in(['vinnet', 'gotit'])],
            'delivery_method' => ['required', 'string', Rule::in(ProjectRespondent::DELIVERY_METHODS)],
            'note' => 'nullable|string|max:255',
        ];

        return array_combine(array_map(fn (string $field) => $prefix . $field, array_keys($rules)), $rules);
    }

    public static function amountRules(): array
    {
        $step = ProjectRespondent::GIFT_AMOUNT_STEP;

        return ['integer', "min:{$step}", 'max:' . ProjectRespondent::GIFT_AMOUNT_MAX, "multiple_of:{$step}"];
    }

    public static function cleanRow(array $row): array
    {
        $clean = [];

        foreach (self::COLUMNS as $column) {
            $value = is_scalar($row[$column] ?? null) ? trim((string) $row[$column]) : '';
            $clean[$column] = $value === '' ? null : $value;
        }

        $clean['channel'] = $clean['channel'] === null ? null : strtolower($clean['channel']);
        $clean['delivery_method'] = strtolower($clean['delivery_method'] ?? ProjectRespondent::DELIVERY_SMS);
        $clean['phone_number'] = self::phone($clean['phone_number']);
        $clean['respondent_phone_number'] = self::phone($clean['respondent_phone_number']);
        $clean['gift_amount'] = self::amount($clean['price_level']);
        $clean['price_level'] = $clean['gift_amount'] === null && $clean['price_level'] !== null ? strtolower($clean['price_level']) : null;

        return $clean;
    }

    // "100000", "100,000", "100.000 đ": the amount in VND. Anything else is a price level.
    private static function amount(?string $value): ?int
    {
        $digits = preg_replace('/\s*(đ|₫|vnd|vnđ)$/iu', '', (string) $value);

        if (preg_match('/^\d{1,3}([.,]\d{3})+$/', $digits)) {
            $digits = str_replace(['.', ','], '', $digits);
        }

        return preg_match('/^\d{1,12}$/', $digits) ? (int) $digits : null;
    }

    // Excel drops the first 0 of a number typed without quotes.
    private static function phone(?string $value): ?string
    {
        if ($value === null) {
            return null;
        }

        $phone = preg_replace('/[\s.\-()+]/', '', $value);

        return match (true) {
            (bool) preg_match('/^84\d{9}$/', $phone) => '0' . substr($phone, 2),
            (bool) preg_match('/^[1-9]\d{8}$/', $phone) => '0' . $phone,
            default => $phone,
        };
    }
}
