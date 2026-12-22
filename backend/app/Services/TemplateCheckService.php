<?php

namespace App\Services;

use App\Models\Quotation;
use Illuminate\Support\Facades\Schema;
use PhpOffice\PhpSpreadsheet\IOFactory;

/**
 * Finds mistakes in a form template before users meet them. The parser is forgiving on purpose, so a typo
 * shows up as a field that is missing or a list without options rather than as an error.
 */
class TemplateCheckService
{
    private const SELECT_TYPES = ['single-select', 'multi-select', 'radio'];

    // What the form can draw at each level; anything else is silently left out of the page.
    private const TOP_TYPES = ['text', 'number', 'textarea', 'radio', 'single-select', 'multi-select', 'repeater', 'section'];
    private const SECTION_TYPES = ['text', 'number', 'textarea', 'radio', 'range', 'single-select', 'multi-select'];
    private const REPEATER_TYPES = ['text', 'number', 'single-select', 'multi-select'];

    private const PROJECT_TYPES = ['F2F', 'CLT', 'HUT', 'CATI'];

    private const COLUMNS = [
        'FIELDS' => ['field_name', 'label', 'type', 'required', 'config_key', 'options_key', 'project_types'],
        'CONFIG' => ['group_key', 'field_name', 'label', 'type', 'required', 'options_key', 'project_types'],
        'SELECT' => ['key', 'value', 'label'],
    ];

    // The page fills these options itself, from the respondent groups entered above.
    private const OPTIONS_FROM_FORM = ['implementation_area.target_audience'];

    private array $errors = [];
    private array $warnings = [];

    /**
     * @return array{errors: list<string>, warnings: list<string>, fields: array<string, list<string>>}
     */
    public function check(string $path): array
    {
        $this->errors = $this->warnings = [];

        if (!is_file($path)) {
            return ['errors' => ["File not found: {$path}"], 'warnings' => [], 'fields' => []];
        }

        $sheets = $this->sheets($path);
        $fields = $this->errors ? [] : $this->checkFields($sheets);

        return ['errors' => $this->errors, 'warnings' => $this->warnings, 'fields' => $fields];
    }

    /**
     * Field codes that saved quotations hold values for but the template no longer has: a renamed code
     * makes the old value disappear from the page.
     *
     * @param array<string, list<string>> $fields section code => its field codes
     * @return array<string, int> "section.field" => quotations holding it
     */
    public function orphanedCodes(array $fields): array
    {
        $orphans = [];

        foreach (Quotation::query()->select(['id', 'data'])->lazyById() as $quotation) {
            $codes = [];

            foreach ($quotation->data ?? [] as $section => $value) {
                // project_types is written by the project itself, not by the form.
                if (!is_array($value) || $value === [] || $section === 'project_types') {
                    continue;
                }

                if (!array_key_exists($section, $fields)) {
                    $codes[] = $section;
                    continue;
                }

                foreach (array_is_list($value) ? $value : [$value] as $row) {
                    foreach (is_array($row) && $fields[$section] ? array_keys($row) : [] as $code) {
                        if (is_string($code) && !in_array($code, $fields[$section], true)) {
                            $codes[] = "{$section}.{$code}";
                        }
                    }
                }
            }

            foreach (array_unique($codes) as $code) {
                $orphans[$code] = ($orphans[$code] ?? 0) + 1;
            }
        }

        arsort($orphans);

        return $orphans;
    }

    private function sheets(string $path): array
    {
        $book = IOFactory::load($path);
        $sheets = [];

        foreach (self::COLUMNS as $name => $columns) {
            $sheet = $book->getSheetByName($name);

            if (!$sheet) {
                $this->errors[] = "Sheet {$name} is missing.";
                continue;
            }

            $rows = $sheet->toArray(null, true, true, false);
            $header = array_map(fn ($cell) => strtolower(trim((string) $cell)), array_shift($rows) ?? []);

            foreach (array_diff($columns, $header) as $column) {
                $this->errors[] = "{$name}: column \"{$column}\" is missing.";
            }

            $sheets[$name] = [];
            foreach ($rows as $index => $row) {
                $named = [];
                foreach ($header as $position => $column) {
                    if ($column !== '') {
                        $named[$column] = trim((string) ($row[$position] ?? ''));
                    }
                }

                if (array_filter($named, 'strlen')) {
                    $sheets[$name][$index + 2] = $named;
                }
            }
        }

        return $sheets;
    }

    /**
     * @return array<string, list<string>>
     */
    private function checkFields(array $sheets): array
    {
        $lists = $this->checkLists($sheets['SELECT']);
        $groups = [];

        foreach ($sheets['CONFIG'] as $line => $row) {
            if ($row['group_key'] === '' || $row['field_name'] === '') {
                $this->errors[] = "CONFIG row {$line}: group_key and field_name are both needed; the row is ignored.";
                continue;
            }

            $groups[$row['group_key']][$line] = $row;
        }

        $fields = [];
        $usedGroups = [];

        foreach ($sheets['FIELDS'] as $line => $row) {
            $code = $row['field_name'];
            $where = "FIELDS row {$line} ({$code})";

            if ($code === '') {
                $this->errors[] = "FIELDS row {$line}: field_name is empty; the row is ignored.";
                continue;
            }

            if (isset($fields[$code])) {
                $this->errors[] = "{$where}: the code is used twice.";
            }

            $fields[$code] = [];
            $this->checkRow($where, $code, $row, self::TOP_TYPES, $lists);

            if (!in_array($row['type'], ['section', 'repeater'], true)) {
                continue;
            }

            $usedGroups[] = $row['config_key'];

            if (!isset($groups[$row['config_key']])) {
                $this->errors[] = "{$where}: no CONFIG rows for config_key \"{$row['config_key']}\", so the section is empty.";
                continue;
            }

            foreach ($groups[$row['config_key']] as $childLine => $child) {
                $childWhere = "CONFIG row {$childLine} ({$code}.{$child['field_name']})";

                if (in_array($child['field_name'], $fields[$code], true)) {
                    $this->errors[] = "{$childWhere}: the code is used twice in this section.";
                }

                $fields[$code][] = $child['field_name'];
                $types = $row['type'] === 'section' ? self::SECTION_TYPES : self::REPEATER_TYPES;
                $this->checkRow($childWhere, "{$code}.{$child['field_name']}", $child, $types, $lists);
            }
        }

        foreach (array_diff(array_keys($groups), $usedGroups) as $group) {
            $this->warnings[] = "CONFIG group \"{$group}\" is not used by any section.";
        }

        return $fields;
    }

    private function checkLists(array $rows): array
    {
        $lists = [];

        foreach ($rows as $line => $row) {
            // The parser skips these, 0 included.
            if (!$row['key'] || !$row['value'] || !$row['label']) {
                $this->errors[] = "SELECT row {$line} ({$row['key']}): key, value and label are all needed and value cannot be 0; the option is ignored.";
                continue;
            }

            if (in_array($row['label'], $lists[$row['key']] ?? [], true)) {
                $this->warnings[] = "SELECT row {$line} ({$row['key']}): \"{$row['label']}\" is listed twice.";
            }

            $lists[$row['key']][] = $row['label'];
        }

        return $lists;
    }

    private function checkRow(string $where, string $code, array $row, array $types, array $lists): void
    {
        if (!in_array($row['type'], $types, true)) {
            $this->errors[] = "{$where}: type \"{$row['type']}\" cannot be shown here. Use one of: " . implode(', ', $types) . '.';
        }

        if ($row['label'] === '') {
            $this->errors[] = "{$where}: label is empty.";
        }

        if (!in_array($row['required'], ['', '0', '1'], true)) {
            $this->errors[] = "{$where}: required must be 0 or 1, not \"{$row['required']}\".";
        }

        $projectTypes = array_filter(array_map('trim', explode(',', $row['project_types'])), 'strlen');

        if (!$projectTypes) {
            $this->warnings[] = "{$where}: project_types is empty, so the field is never shown.";
        }

        foreach (array_diff($projectTypes, self::PROJECT_TYPES) as $projectType) {
            $this->errors[] = "{$where}: unknown project type \"{$projectType}\".";
        }

        if (in_array($row['type'], self::SELECT_TYPES, true) && !in_array($code, self::OPTIONS_FROM_FORM, true)) {
            $this->checkOptions($where, $row['options_key'], $lists);
        }
    }

    private function checkOptions(string $where, string $key, array $lists): void
    {
        if ($key === '') {
            $this->errors[] = "{$where}: options_key is empty, so there is nothing to choose.";
        } elseif (str_starts_with($key, 'db:')) {
            $table = substr($key, 3);

            if (!Schema::hasTable($table)) {
                $this->errors[] = "{$where}: database table \"{$table}\" does not exist.";
            }
        } elseif (!isset($lists[str_replace('excel:', '', $key)])) {
            $this->errors[] = "{$where}: the SELECT sheet has no list \"" . str_replace('excel:', '', $key) . '".';
        }
    }
}
