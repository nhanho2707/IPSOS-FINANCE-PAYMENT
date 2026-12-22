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
     * Labels of the required fields still empty, as "Section › Field". Only fields shown for the project's
     * type count. Columns of a repeater are checked by the form when a row is added.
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

            if ($field['type'] !== 'section') {
                if ($field['required'] && $this->isBlank($data[$field['name']] ?? null)) {
                    $missing[] = $this->label($field);
                }

                continue;
            }

            foreach ($field['fields'] ?? [] as $child) {
                if (!$child['hidden'] && $child['required'] && $this->isBlank($data[$field['name']][$child['name']] ?? null)) {
                    $missing[] = $this->label($field) . ' › ' . $this->label($child);
                }
            }
        }

        return $missing;
    }

    // The form reads the type from the same place: the top level of the quotation data, first entry only.
    private function projectTypeOf(array $data): ?string
    {
        $type = $data['project_types'] ?? null;

        if (is_array($type)) {
            $type = reset($type);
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
