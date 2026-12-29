import React, { useId } from "react";
import { Autocomplete, Box, FormControlLabel, FormHelperText, Radio, RadioGroup, TextField, Typography } from "@mui/material";
import { visuallyHidden } from "../../../utils/visuallyHidden";
import ReactQuill from "react-quill";
import "react-quill/dist/quill.snow.css";
import { useTranslation } from "react-i18next";
import { FieldOption, FieldSchema } from "../../../config/QuotationConfig";
import { InputRule, useInputRule } from "../../../hook/useInputRule";
import { asRecord, fieldLabel, htmlToText, PROJECT_TYPE_FIELD, selectedOption, selectedOptions } from "./quotationSchema";

const INPUT_RULES: Record<string, InputRule> = {
    internal_code: "maskXXXX_XXXX",
    project_name: "uppercaseNoSpecial",
};

// Copied to the project when the quotation is approved.
const PROJECT_FIELDS = ["internal_code", "project_name", "platform", "project_objectives"];

export const isWideField = (field: FieldSchema) => ["textarea", "radio"].includes(field.type);

interface FieldInputProps {
    field: FieldSchema;
    value: unknown;
    options: FieldOption[];
    // The field that has to be chosen first, e.g. the industry before the category.
    waitsFor?: FieldSchema;
    missing?: boolean;
    disabled?: boolean;
    // Position in a table: the column header is the visible label, so the cell carries a hidden one.
    row?: number;
    // The card's title already is the label.
    hideLabel?: boolean;
    autoFocus?: boolean;
    onChange: (value: unknown) => void;
}

const FieldInput: React.FC<FieldInputProps> = ({ field, value, options, waitsFor, missing = false, disabled = false, row, hideLabel = false, autoFocus, onChange }) => {
    const { t } = useTranslation();
    const { apply } = useInputRule();
    const id = useId();
    const labelId = `${id}-label`;
    const inCell = row !== undefined;
    const label = fieldLabel(field);
    const isGroup = ["textarea", "radio", "range"].includes(field.type);

    const helper = [
        waitsFor && t("quotation.form.chooseFirst", { field: fieldLabel(waitsFor) }),
        !inCell && PROJECT_FIELDS.includes(field.name) && t("quotation.form.appliedOnApproval"),
    ].filter(Boolean).join(" ");

    const control = (() => {
        switch (field.type) {
            case "textarea":
                return (
                    <Box sx={{
                        "& .ql-toolbar": { borderColor: missing ? "error.main" : "divider", borderRadius: "8px 8px 0 0" },
                        "& .ql-container": { borderColor: missing ? "error.main" : "divider", borderRadius: "0 0 8px 8px", fontFamily: "inherit" },
                        "& .ql-editor": { typography: "body1", minHeight: 88 },
                        "& .ql-editor.ql-blank::before": { fontStyle: "normal", color: "text.disabled" },
                    }}>
                        <ReactQuill
                            theme="snow"
                            readOnly={disabled}
                            value={typeof value === "string" ? value : ""}
                            placeholder={field.placeholder ?? ""}
                            // The editor also reports its own clean-up of older text, which is not an edit.
                            onChange={(html, _delta, source) => {
                                if (source === "user") onChange(htmlToText(html) === "" ? "" : html);
                            }}
                        />
                    </Box>
                );

            case "radio":
                return (
                    <RadioGroup row aria-labelledby={labelId} value={value === null || value === undefined ? "" : String(value)} onChange={(event) => onChange(event.target.value)}>
                        {options.map((option) => (
                            <FormControlLabel key={option.value} value={String(option.value)} control={<Radio size="small" />} label={option.label} disabled={disabled} />
                        ))}
                    </RadioGroup>
                );

            case "range": {
                const range = asRecord(value);
                return (
                    <Box sx={{ display: "flex", gap: 1 }}>
                        {(["from", "to"] as const).map((bound) => (
                            <TextField
                                key={bound}
                                fullWidth
                                size="small"
                                type="number"
                                label={t(`quotation.form.${bound}`)}
                                disabled={disabled}
                                value={range[bound] ?? ""}
                                onChange={(event) => onChange({ ...range, [bound]: event.target.value === "" ? null : Number(event.target.value) })}
                            />
                        ))}
                    </Box>
                );
            }

            case "single-select":
                return (
                    <Autocomplete
                        id={id}
                        fullWidth
                        size="small"
                        options={options}
                        value={selectedOption(value, options)}
                        disabled={disabled || Boolean(waitsFor)}
                        disableClearable={field.name === PROJECT_TYPE_FIELD}
                        getOptionLabel={(option) => option.label}
                        isOptionEqualToValue={(option, chosen) => option.label === chosen.label}
                        onChange={(_event, option) => onChange(option === null || inCell ? option : [option.label])}
                        renderInput={(params) => <TextField {...params} error={missing} autoFocus={autoFocus} placeholder={t("quotation.form.select")} />}
                    />
                );

            case "multi-select":
                return (
                    <Autocomplete
                        id={id}
                        multiple
                        fullWidth
                        size="small"
                        disableCloseOnSelect
                        options={options}
                        value={selectedOptions(value, options)}
                        disabled={disabled || Boolean(waitsFor)}
                        getOptionLabel={(option) => option.label}
                        isOptionEqualToValue={(option, chosen) => option.label === chosen.label}
                        onChange={(_event, chosen) => onChange(chosen)}
                        renderInput={(params) => (
                            <TextField {...params} error={missing} placeholder={selectedOptions(value, options).length === 0 ? t("quotation.form.select") : ""} />
                        )}
                    />
                );

            default:
                return (
                    <TextField
                        id={id}
                        fullWidth
                        size="small"
                        type={field.type === "number" ? "number" : "text"}
                        disabled={disabled}
                        error={missing}
                        autoFocus={autoFocus}
                        placeholder={field.placeholder ?? ""}
                        value={value ?? ""}
                        onChange={(event) => onChange(apply(event.target.value, INPUT_RULES[field.name]))}
                    />
                );
        }
    })();

    const labelProps = isGroup ? { component: "span" as const, id: labelId } : { component: "label" as const, htmlFor: id };

    return (
        <Box
            role={isGroup && field.type !== "radio" ? "group" : undefined}
            aria-labelledby={isGroup && field.type !== "radio" ? labelId : undefined}
            sx={{ minWidth: 0 }}
        >
            <Box sx={inCell || hideLabel ? visuallyHidden : { display: "flex", alignItems: "baseline", flexWrap: "wrap", columnGap: 1, mb: 0.75 }}>
                <Typography variant="body2" sx={{ fontWeight: 500 }} {...labelProps}>
                    {inCell ? t("quotation.form.cellLabel", { label, row: row + 1 }) : label}
                </Typography>
                {field.required && !inCell && (
                    <Typography variant="caption" sx={{ color: missing ? "error.main" : "text.secondary" }}>{t("quotation.form.required")}</Typography>
                )}
            </Box>
            {control}
            {helper && <FormHelperText sx={{ mx: 0 }}>{helper}</FormHelperText>}
        </Box>
    );
};

export default FieldInput;
