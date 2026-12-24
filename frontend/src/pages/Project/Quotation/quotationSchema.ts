import { FeedbacksMap, FeedbackThread, FieldOption, FieldSchema, FormValues } from "../../../config/QuotationConfig";

// The form is drawn from the Excel template, so nothing here lists its fields. The few names below are the
// fields with a behaviour the template has no column for.
const PARENT_FIELD: Record<string, string> = { category: "industry", subcategory: "category" };
export const PROJECT_TYPES = ["CLT", "F2F", "HUT", "CATI"];
const SUMMED_COLUMNS = ["sample_size_main", "sample_size_booster"];
export const PROJECT_TYPE_FIELD = "project_types";

export interface FormSection {
    name: string;
    label: string;
    // "root": fields that stand on their own in the template, with their values at the top level.
    kind: "fields" | "rows" | "root";
    fields: FieldSchema[];
}

export interface MissingField {
    field: string;
    label: string;
    // Row index in a table.
    row?: number;
}

export const fieldLabel = (field: Pick<FieldSchema, "name" | "label">): string =>
    field.label.replace("(*)", "").trim() || field.name;

// With `rootLabel` the fields without a section share one card instead of getting a card each.
export const toSections = (schema: FieldSchema[], rootLabel?: string): FormSection[] => {
    const visible = schema.filter((field) => !field.hidden);
    const loose = rootLabel === undefined ? [] : visible.filter((field) => !["section", "repeater"].includes(field.type));
    const root: FormSection[] = loose.length > 0 ? [{ name: "root", label: rootLabel ?? "", kind: "root", fields: loose }] : [];

    return [...root, ...visible
        .filter((field) => !loose.includes(field))
        .map((field): FormSection => {
            const children = (field.fields ?? []).filter((child) => !child.hidden);
            if (field.type === "section") return { name: field.name, label: fieldLabel(field), kind: "fields", fields: children };
            if (field.type === "repeater") return { name: field.name, label: fieldLabel(field), kind: "rows", fields: children };
            return { name: field.name, label: fieldLabel(field), kind: "root", fields: [field] };
        })];
};

// The card's title already names its only field.
export const isSingleField = (section: FormSection): boolean => section.kind === "root" && section.fields.length === 1;

// Laravel sends an empty object as [], so an array never counts as a record.
export const asRecord = (value: unknown): FormValues =>
    value !== null && typeof value === "object" && !Array.isArray(value) ? (value as FormValues) : {};

export const asRows = (value: unknown): FormValues[] => (Array.isArray(value) ? value.map(asRecord) : []);

export const getSectionValues = (section: FormSection, values: FormValues): FormValues =>
    section.kind === "root" ? values : asRecord(values[section.name]);

export const setSectionField = (section: FormSection, values: FormValues, field: string, value: unknown): FormValues => {
    if (section.kind === "root") return { ...values, [field]: value };

    const next = { ...asRecord(values[section.name]), [field]: value };
    // A category belongs to an industry and a subcategory to a category, so a new parent empties what is below it.
    for (let parent = field, child = childOf(parent); child; parent = child, child = childOf(parent)) {
        next[child] = null;
    }
    return { ...values, [section.name]: next };
};

const childOf = (parent: string): string | undefined =>
    Object.keys(PARENT_FIELD).find((child) => PARENT_FIELD[child] === parent);

// The first version of a project is created from the project itself, with its values at the top level.
// They are shown in the section they belong to; the backend reads them the same way (sectionValue).
export const placeProjectValues = (sections: FormSection[], data: unknown): FormValues => {
    const values = { ...asRecord(data) };

    sections.filter((section) => section.kind === "fields").forEach((section) => {
        const current = asRecord(values[section.name]);
        const early = section.fields.filter((field) =>
            !(field.name in current) && values[field.name] !== undefined && values[field.name] !== null
        );
        if (early.length > 0) {
            values[section.name] = { ...current, ...Object.fromEntries(early.map((field) => [field.name, values[field.name]])) };
        }
    });

    return values;
};

// The type chosen in the quotation, which decides its forms; mirrors QuotationTemplateService::projectTypeOf.
export const projectTypeOf = (data: unknown): string | undefined => {
    const values = asRecord(data);
    const design = asRecord(values.fieldwork_design);
    const type = PROJECT_TYPE_FIELD in design ? design[PROJECT_TYPE_FIELD] : values[PROJECT_TYPE_FIELD];
    return selectedOptions(type, []).map((option) => option.label).find((label) => PROJECT_TYPES.includes(label));
};

// Sets the type while no form is known yet; placeProjectValues then moves it into its section.
export const withProjectType = (data: FormValues, type: string): FormValues => {
    const design = asRecord(data.fieldwork_design);
    return PROJECT_TYPE_FIELD in design
        ? { ...data, fieldwork_design: { ...design, [PROJECT_TYPE_FIELD]: [type] } }
        : { ...data, [PROJECT_TYPE_FIELD]: [type] };
};

export const htmlToText = (html: string): string => {
    if (!html.includes("<") && !html.includes("&")) return html;
    const withBreaks = html.replace(/<br\s*\/?>|<\/(p|li|h[1-6]|div)>/gi, "$&\n");
    return (new DOMParser().parseFromString(withBreaks, "text/html").body.textContent ?? "").trim();
};

export const isBlank = (value: unknown): boolean => {
    if (value === null || value === undefined) return true;
    if (Array.isArray(value)) return value.every(isBlank);
    if (typeof value === "object") return Object.values(value).every(isBlank);
    return typeof value === "string" && htmlToText(value).trim() === "";
};

const labelOf = (value: unknown): string => {
    if (value === null || value === undefined) return "";
    if (typeof value === "object") return String((value as Partial<FieldOption>).label ?? "");
    return String(value);
};

export const displayText = (field: FieldSchema, value: unknown): string => {
    if (isBlank(value)) return "";

    switch (field.type) {
        case "radio":
            return field.options?.find((option) => String(option.value) === String(value))?.label ?? labelOf(value);
        case "range": {
            const { from, to } = asRecord(value);
            return [from, to].filter((bound) => !isBlank(bound)).join(" – ");
        }
        case "textarea":
            return htmlToText(String(value));
        default:
            return Array.isArray(value) ? value.map(labelOf).filter(Boolean).join(", ") : labelOf(value);
    }
};

// A single choice is stored as [label] in a section and as the whole option in a table row; older data has either.
export const selectedOption = (value: unknown, options: FieldOption[]): FieldOption | null => {
    const label = labelOf(Array.isArray(value) ? value[0] : value);
    if (!label) return null;
    // A choice that has since left the list stays visible instead of looking empty.
    return options.find((option) => option.label === label) ?? { value: label, label };
};

export const selectedOptions = (value: unknown, options: FieldOption[]): FieldOption[] =>
    (Array.isArray(value) ? value : value ? [value] : [])
        .map((item) => selectedOption(item, options))
        .filter((option): option is FieldOption => option !== null);

export const fieldOptions = (
    section: FormSection,
    field: FieldSchema,
    values: FormValues
): { options: FieldOption[]; waitsFor?: FieldSchema } => {
    const options = field.options ?? [];

    // The respondent groups to choose from are the ones entered in the table above.
    if (section.name === "implementation_area" && field.name === "target_audience") {
        const names = asRows(values.target_audiences).map((row) => labelOf(row.target_audience)).filter(Boolean);
        return { options: [...new Set(names)].map((name) => ({ value: name, label: name })) };
    }

    if (field.name === PROJECT_TYPE_FIELD) return { options: options.filter((option) => PROJECT_TYPES.includes(option.label)) };

    const parent = section.fields.find((other) => other.name === PARENT_FIELD[field.name]);
    if (!parent) return { options };

    const parentOption = selectedOption(getSectionValues(section, values)[parent.name], parent.options ?? []);
    if (!parentOption) return { options: [], waitsFor: parent };
    // Without parents in the list there is nothing to narrow it by.
    if (options.every((option) => option.parent === undefined || option.parent === null)) return { options };
    return { options: options.filter((option) => String(option.parent) === String(parentOption.value)) };
};

// Mirrors QuotationTemplateService::missingRequired, which refuses to submit with any of these empty.
export const missingFields = (section: FormSection, values: FormValues): MissingField[] => {
    const required = section.fields.filter((field) => field.required);

    if (section.kind === "rows") {
        return asRows(values[section.name]).flatMap((row, index) =>
            isBlank(row) ? [] : required
                .filter((field) => isBlank(row[field.name]))
                .map((field) => ({ field: field.name, label: fieldLabel(field), row: index }))
        );
    }

    const current = getSectionValues(section, values);
    return required
        .filter((field) => isBlank(current[field.name]))
        .map((field) => ({ field: field.name, label: fieldLabel(field) }));
};

export const countRequired = (section: FormSection, values: FormValues): number => {
    const required = section.fields.filter((field) => field.required).length;
    return section.kind === "rows" ? required * asRows(values[section.name]).filter((row) => !isBlank(row)).length : required;
};

export const countFilled = (section: FormSection, values: FormValues): number => {
    if (section.kind === "rows") return asRows(values[section.name]).filter((row) => !isBlank(row)).length;
    const current = getSectionValues(section, values);
    return section.fields.filter((field) => !isBlank(current[field.name])).length;
};

export const withoutBlankRows = (sections: FormSection[], values: FormValues): FormValues => {
    const next = { ...values };
    sections.filter((section) => section.kind === "rows" && section.name in next).forEach((section) => {
        next[section.name] = asRows(next[section.name]).filter((row) => !isBlank(row));
    });
    return next;
};

export const columnTotals = (section: FormSection, values: FormValues): { label: string; total: number }[] => {
    if (section.kind !== "rows") return [];
    const rows = asRows(values[section.name]);
    return section.fields
        .filter((field) => SUMMED_COLUMNS.includes(field.name))
        .map((field) => ({ label: fieldLabel(field), total: rows.reduce((sum, row) => sum + (Number(row[field.name]) || 0), 0) }))
        .filter((column) => column.total > 0);
};

// Two values are the same when they only differ in key order or in empty fields, so typing a word and
// deleting it again does not count as a change.
export const fingerprint = (value: unknown): string =>
    JSON.stringify(value, (_key, item) => {
        if (item === null || typeof item !== "object" || Array.isArray(item)) return item;
        const record = item as FormValues;
        return Object.fromEntries(Object.keys(record).filter((key) => !isBlank(record[key])).sort().map((key) => [key, record[key]]));
    });

export type RowChange = "same" | "changed" | "added" | "removed";

export interface ComparedRow {
    change: RowChange;
    current?: FormValues;
    previous?: FormValues;
}

// Rows have no id. Identical rows pair up first, then the rows that share the most cells, starting with the
// first column (the province, the audience): adding a row on top does not mark every row below it.
export const compareRows = (fields: FieldSchema[], current: FormValues[], previous: FormValues[]): ComparedRow[] => {
    const cells = (row: FormValues) => fields.map((field) => displayText(field, row[field.name]));
    const currentCells = current.map(cells);
    const previousCells = previous.map(cells);
    const pairs = new Map<number, number>();
    const free = new Set(previous.keys());

    const pair = (score: (a: string[], b: string[]) => number, minimum: number) => currentCells.forEach((row, index) => {
        if (pairs.has(index)) return;
        let best = -1;
        let bestScore = minimum - 1;
        free.forEach((candidate) => {
            const value = score(row, previousCells[candidate]);
            if (value > bestScore) [best, bestScore] = [candidate, value];
        });
        if (best >= 0) {
            pairs.set(index, best);
            free.delete(best);
        }
    });

    pair((a, b) => (a.every((cell, i) => cell === b[i]) ? 1 : 0), 1);
    pair((a, b) => (a[0] === b[0] ? a.filter((cell, i) => cell === b[i]).length : 0), 1);

    return [
        ...current.map((row, index): ComparedRow => {
            const match = pairs.get(index);
            if (match === undefined) return { change: "added", current: row };
            const same = currentCells[index].every((cell, i) => cell === previousCells[match][i]);
            return { change: same ? "same" : "changed", current: row, previous: previous[match] };
        }),
        ...[...free].map((index): ComparedRow => ({ change: "removed", previous: previous[index] })),
    ];
};

export const countChanges = (section: FormSection, values: FormValues, previous: FormValues): number => {
    if (section.kind === "rows") {
        return compareRows(section.fields, asRows(values[section.name]), asRows(previous[section.name]))
            .filter((row) => row.change !== "same").length;
    }
    const current = getSectionValues(section, values);
    const before = getSectionValues(section, previous);
    return section.fields.filter((field) => displayText(field, current[field.name]) !== displayText(field, before[field.name])).length;
};

export type ThreadStatus = "none" | "pending" | "resolved" | "rejected";

export const threadStatus = (thread: FeedbackThread | undefined): ThreadStatus => {
    const last = thread?.[thread.length - 1];
    if (!last) return "none";
    return last.type === "feedback" ? "pending" : last.status ?? "none";
};

export const countPendingThreads = (feedbacks: FeedbacksMap | undefined): number =>
    Object.values(feedbacks ?? {}).filter((thread) => threadStatus(thread) === "pending").length;

export const sectionAnchor = (name: string): string => `section-${name}`;
