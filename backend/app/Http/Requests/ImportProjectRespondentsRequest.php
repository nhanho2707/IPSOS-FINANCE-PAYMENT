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
        'phone_number', 'email', 'price_level', 'channel', 'delivery_method',
    ];

    public function authorize(): bool
    {
        return true;
    }

    protected function prepareForValidation(): void
    {
        $rows = $this->input('project_respondents');

        if (is_array($rows)) {
            $this->merge(['project_respondents' => array_map(fn ($row) => is_array($row) ? $this->cleanRow($row) : $row, $rows)]);
        }
    }

    public function rules(): array
    {
        $step = ProjectRespondent::GIFT_AMOUNT_STEP;
        $max = ProjectRespondent::GIFT_AMOUNT_MAX;

        return [
            'project_respondents' => 'required|array',
            'project_respondents.*.instance_id' => 'nullable|string|max:100',
            'project_respondents.*.shell_chainid' => 'nullable|string|max:100',
            'project_respondents.*.location_id' => 'nullable|string|max:255',
            'project_respondents.*.province_name' => 'nullable|string|max:255',
            'project_respondents.*.employee_id' => 'nullable|string|max:255',
            'project_respondents.*.respondent_phone_number' => 'nullable|string|max:20',
            'project_respondents.*.phone_number' => ['required', 'string', 'regex:/^0\d{9,10}$/'],
            'project_respondents.*.email' => 'nullable|string|email|max:255',
            'project_respondents.*.price_level' => ['nullable', 'string', 'regex:/^(main|boosters?|none?)(_\d+)?$/'],
            'project_respondents.*.gift_amount' => [
                'required_without:project_respondents.*.price_level', 'nullable', 'integer', "min:{$step}", "max:{$max}", "multiple_of:{$step}",
            ],
            'project_respondents.*.channel' => ['required', 'string', Rule::in(['vinnet', 'gotit'])],
            'project_respondents.*.delivery_method' => ['required', 'string', Rule::in(ProjectRespondent::DELIVERY_METHODS)],
        ];
    }

    private function cleanRow(array $row): array
    {
        $clean = [];

        foreach (self::COLUMNS as $column) {
            $value = is_scalar($row[$column] ?? null) ? trim((string) $row[$column]) : '';
            $clean[$column] = $value === '' ? null : $value;
        }

        $clean['channel'] = $clean['channel'] === null ? null : strtolower($clean['channel']);
        $clean['delivery_method'] = strtolower($clean['delivery_method'] ?? ProjectRespondent::DELIVERY_SMS);
        $clean['phone_number'] = $this->phone($clean['phone_number']);
        $clean['respondent_phone_number'] = $this->phone($clean['respondent_phone_number']);
        $clean['gift_amount'] = $this->amount($clean['price_level']);
        $clean['price_level'] = $clean['gift_amount'] === null && $clean['price_level'] !== null ? strtolower($clean['price_level']) : null;

        return $clean;
    }

    // "100000", "100,000", "100.000 đ": the amount in VND. Anything else is a price level.
    private function amount(?string $value): ?int
    {
        $digits = preg_replace('/\s*(đ|₫|vnd|vnđ)$/iu', '', (string) $value);

        if (preg_match('/^\d{1,3}([.,]\d{3})+$/', $digits)) {
            $digits = str_replace(['.', ','], '', $digits);
        }

        return preg_match('/^\d{1,12}$/', $digits) ? (int) $digits : null;
    }

    // Excel drops the first 0 of a number typed without quotes.
    private function phone(?string $value): ?string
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
