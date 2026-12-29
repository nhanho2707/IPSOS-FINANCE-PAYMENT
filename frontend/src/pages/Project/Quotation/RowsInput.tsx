import React, { useState } from "react";
import { Box, Button, IconButton, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Tooltip, Typography } from "@mui/material";
import { visuallyHidden } from "../../../utils/visuallyHidden";
import { Add, DeleteOutlineOutlined } from "@mui/icons-material";
import { useTranslation } from "react-i18next";
import { FormValues } from "../../../config/QuotationConfig";
import FieldInput from "./FieldInput";
import { asRows, fieldLabel, fieldOptions, FormSection, MissingField } from "./quotationSchema";

interface RowsInputProps {
    section: FormSection;
    values: FormValues;
    missing: MissingField[];
    disabled?: boolean;
    onChange: (rows: FormValues[]) => void;
}

// A table of the form, edited in place.
const RowsInput: React.FC<RowsInputProps> = ({ section, values, missing, disabled = false, onChange }) => {
    const { t } = useTranslation();
    const rows = asRows(values[section.name]);
    const [ addedRow, setAddedRow ] = useState<number | null>(null);

    const setCell = (row: number, field: string, value: unknown) =>
        onChange(rows.map((current, index) => (index === row ? { ...current, [field]: value } : current)));

    return (
        <Box>
            {rows.length === 0 ? (
                <Typography variant="body2" sx={{ color: "text.secondary", mb: 1.5 }}>{t("quotation.form.noRows")}</Typography>
            ) : (
                <TableContainer sx={{ mb: 1 }}>
                    <Table size="small" sx={{ "& td, & th": { px: 0.75 }, "& td:first-of-type, & th:first-of-type": { pl: 0 }, "& td": { verticalAlign: "top" } }}>
                        <TableHead>
                            <TableRow>
                                {section.fields.map((field) => (
                                    <TableCell key={field.name} sx={{ minWidth: field.type === "number" ? 120 : 170 }}>
                                        {fieldLabel(field)}
                                        {field.required && <Box component="span" sx={{ color: "error.main" }} aria-label={t("quotation.form.required")}> *</Box>}
                                    </TableCell>
                                ))}
                                <TableCell sx={{ width: 44 }}><Box component="span" sx={visuallyHidden}>{t("quotation.form.actions")}</Box></TableCell>
                            </TableRow>
                        </TableHead>
                        <TableBody>
                            {rows.map((row, index) => (
                                <TableRow key={index}>
                                    {section.fields.map((field, column) => (
                                        <TableCell key={field.name}>
                                            <FieldInput
                                                field={field}
                                                row={index}
                                                value={row[field.name]}
                                                disabled={disabled}
                                                autoFocus={index === addedRow && column === 0}
                                                missing={missing.some((item) => item.row === index && item.field === field.name)}
                                                onChange={(value) => setCell(index, field.name, value)}
                                                {...fieldOptions(section, field, values)}
                                            />
                                        </TableCell>
                                    ))}
                                    <TableCell>
                                        <Tooltip title={t("quotation.form.removeRow")}>
                                            <span>
                                                <IconButton
                                                    aria-label={t("quotation.form.removeRowN", { row: index + 1 })}
                                                    disabled={disabled}
                                                    onClick={() => { setAddedRow(null); onChange(rows.filter((_, other) => other !== index)); }}
                                                >
                                                    <DeleteOutlineOutlined fontSize="small" />
                                                </IconButton>
                                            </span>
                                        </Tooltip>
                                    </TableCell>
                                </TableRow>
                            ))}
                        </TableBody>
                    </Table>
                </TableContainer>
            )}
            <Button size="small" variant="outlined" color="inherit" startIcon={<Add />} disabled={disabled} onClick={() => { setAddedRow(rows.length); onChange([...rows, {}]); }}>
                {t("quotation.form.addRow")}
            </Button>
        </Box>
    );
};

export default RowsInput;
