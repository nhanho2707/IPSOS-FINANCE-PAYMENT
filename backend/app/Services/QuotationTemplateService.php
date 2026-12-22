<?php

namespace App\Services;

use App\Models\Project;
use App\Models\Quotation;

class QuotationTemplateService
{
    public function __construct(private readonly TemplateParserService $parser)
    {
    }

    public static function path(): string
    {
        return storage_path('schema/quotation_template.xlsx');
    }

    public function forProject(Project $project, ?string $projectType = null): array
    {
        return $this->parser->parse(self::path(), $projectType ?? $project->projectTypes()->pluck('name')->implode(','));
    }

    /**
     * A version that left the draft stage keeps the form it was submitted with. Versions submitted before
     * snapshots existed fall back to the current template.
     */
    public function forVersion(Quotation $quotation): array
    {
        if (!$quotation->isEditable() && $quotation->schema_snapshot) {
            return $quotation->schema_snapshot;
        }

        return $this->forProject($quotation->project, $this->projectTypeOf($quotation->data ?? []));
    }

    /**
     * Labels of the required fields still empty, as "Section › Field" ("Section › 2 › Column" in a table).
     * Only fields shown for the project's type count. The form marks the same ones (quotationSchema.ts).
     *
     * @return list<string>
     */
    public function missingRequired(Quotation $quotation): array
    {
        $data = $quotation->data ?? [];
        $missing = [];

        foreach ($this->forVersion($quotation) as $field) {
            if ($field['hidden']) {
                continue;
            }

            $label = $this->label($field);
            $required = array_filter($field['fields'] ?? [], fn (array $child) => !$child['hidden'] && $child['required']);

            if ($field['type'] === 'section') {
                foreach ($required as $child) {
                    if ($this->isBlank(self::sectionValue($data, $field['name'], $child['name']))) {
                        $missing[] = "{$label} › " . $this->label($child);
                    }
                }
            } elseif ($field['type'] === 'repeater') {
                $rows = is_array($data[$field['name']] ?? null) ? array_values($data[$field['name']]) : [];

                foreach ($rows as $index => $row) {
                    foreach ($this->isBlank($row) ? [] : $required as $child) {
                        if ($this->isBlank($row[$child['name']] ?? null)) {
                            $missing[] = "{$label} › " . ($index + 1) . ' › ' . $this->label($child);
                        }
                    }
                }
            } elseif ($field['required'] && $this->isBlank($data[$field['name']] ?? null)) {
                $missing[] = $label;
            }
        }

        return $missing;
    }

    /**
     * The first version of a project is created from the project itself, with its values at the top level;
     * the form moves them into their section when it is saved.
     */
    public static function sectionValue(array $data, string $section, string $field): mixed
    {
        $values = is_array($data[$section] ?? null) ? $data[$section] : [];

        return array_key_exists($field, $values) ? $values[$field] : ($data[$field] ?? null);
    }

    // The type chosen in the quotation decides which form it gets.
    private function projectTypeOf(array $data): ?string
    {
        $type = self::sectionValue($data, 'fieldwork_design', 'project_types');

        if (is_array($type)) {
            $type = $type['label'] ?? reset($type);
        }

        if (is_array($type)) {
            $type = $type['label'] ?? null;
        }

        return is_string($type) && $type !== '' ? $type : null;
    }

    private function label(array $field): string
    {
        return trim(str_replace('(*)', '', $field['label'])) ?: $field['name'];
    }

    // Long text is stored as HTML, so an emptied field can still hold "<p></p>".
    private function isBlank(mixed $value): bool
    {
        if (is_array($value)) {
            return array_filter($value, fn ($item) => !$this->isBlank($item)) === [];
        }

        return $value === null
            || (is_string($value) && trim(html_entity_decode(strip_tags($value)), " \t\n\r\0\x0B\u{A0}") === '');
    }
}
