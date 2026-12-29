import React from "react";
import { Box, ButtonBase, Collapse, Paper, Typography } from "@mui/material";
import { ExpandMore } from "@mui/icons-material";
import { useTranslation } from "react-i18next";
import { FormValues } from "../../../config/QuotationConfig";
import StatusChip from "../../../components/StatusChip";
import { formatNumber } from "../../../utils/format";
import FieldInput, { isWideField } from "./FieldInput";
import RowsInput from "./RowsInput";
import { columnTotals, countFilled, fieldOptions, FormSection, getSectionValues, isSingleField, missingFields, sectionAnchor, setSectionField } from "./quotationSchema";

interface SchemaFormProps {
    sections: FormSection[];
    values: FormValues;
    disabled?: boolean;
    expanded: string[];
    // Without it the cards stay open.
    onToggle?: (section: string) => void;
    onChange: (values: FormValues, field: string) => void;
}

export const TotalsText: React.FC<{ section: FormSection; values: FormValues }> = ({ section, values }) => {
    const { t } = useTranslation();
    const totals = columnTotals(section, values);

    return totals.length > 0 ? (
        <Typography variant="body2" sx={{ color: "text.secondary" }}>
            {t("quotation.form.total", { values: totals.map(({ label, total }) => `${label} ${formatNumber(total)}`).join(" · ") })}
        </Typography>
    ) : null;
};

// The editable form, one card per section of the template.
const SchemaForm: React.FC<SchemaFormProps> = ({ sections, values, disabled = false, expanded, onToggle, onChange }) => {
    const { t } = useTranslation();

    const summary = (section: FormSection): string => {
        const filled = countFilled(section, values);
        if (section.kind === "rows") return t("quotation.form.rows", { count: filled });
        if (isSingleField(section)) return t(filled ? "quotation.form.filled" : "quotation.form.empty");
        return t("quotation.form.filledOf", { filled, total: section.fields.length });
    };

    return (
        <Box sx={{ display: "flex", flexDirection: "column", gap: 1.5 }}>
            {sections.map((section) => {
                const open = expanded.includes(section.name);
                const missing = missingFields(section, values);
                const current = getSectionValues(section, values);
                const anchor = sectionAnchor(section.name);

                return (
                    <Paper
                        key={section.name}
                        component="section"
                        id={anchor}
                        aria-labelledby={`${anchor}-title`}
                        elevation={0}
                        sx={{ border: 1, borderColor: "divider", borderRadius: "12px", scrollMarginTop: { xs: 72, md: 16 } }}
                    >
                        <ButtonBase
                            onClick={() => onToggle?.(section.name)}
                            disabled={!onToggle}
                            aria-expanded={open}
                            aria-controls={`${anchor}-body`}
                            sx={{ width: "100%", display: "flex", justifyContent: "flex-start", textAlign: "left", flexWrap: "wrap", gap: 1, px: 2.25, py: 1.5, borderRadius: "12px" }}
                        >
                            <Typography id={`${anchor}-title`} variant="h3" component="h2">{section.label}</Typography>
                            {missing.length > 0 && <StatusChip tone="danger" label={t("quotation.form.missing", { count: missing.length })} />}
                            <Box sx={{ ml: "auto", display: "flex", alignItems: "center", gap: 1 }}>
                                {open ? <TotalsText section={section} values={values} /> : (
                                    <Typography variant="body2" sx={{ color: "text.secondary" }}>{summary(section)}</Typography>
                                )}
                                {onToggle && <ExpandMore fontSize="small" sx={{ color: "text.secondary", transform: open ? "rotate(180deg)" : "none", transition: "transform 150ms" }} />}
                            </Box>
                        </ButtonBase>
                        <Collapse in={open} unmountOnExit id={`${anchor}-body`}>
                            <Box sx={{ px: 2.25, pt: 1, pb: 2.25 }}>
                                {section.kind === "rows" ? (
                                    <RowsInput
                                        section={section}
                                        values={values}
                                        missing={missing}
                                        disabled={disabled}
                                        onChange={(rows) => onChange({ ...values, [section.name]: rows }, section.name)}
                                    />
                                ) : (
                                    <Box sx={{ display: "grid", gridTemplateColumns: { xs: "minmax(0, 1fr)", sm: "repeat(2, minmax(0, 1fr))" }, gap: "16px 20px" }}>
                                        {section.fields.map((field) => (
                                            <Box key={field.name} sx={{ minWidth: 0, gridColumn: isWideField(field) ? "1 / -1" : undefined }}>
                                                <FieldInput
                                                    field={field}
                                                    value={current[field.name]}
                                                    hideLabel={isSingleField(section)}
                                                    disabled={disabled}
                                                    missing={missing.some((item) => item.field === field.name)}
                                                    onChange={(value) => onChange(setSectionField(section, values, field.name, value), field.name)}
                                                    {...fieldOptions(section, field, values)}
                                                />
                                            </Box>
                                        ))}
                                    </Box>
                                )}
                            </Box>
                        </Collapse>
                    </Paper>
                );
            })}
        </Box>
    );
};

export default SchemaForm;
