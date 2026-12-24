import React from "react";
import { Box, Button, Link, Paper, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Typography } from "@mui/material";
import { ChatBubbleOutlineOutlined } from "@mui/icons-material";
import { useTranslation } from "react-i18next";
import { FeedbacksMap, FieldSchema, FormValues } from "../../../config/QuotationConfig";
import { FEEDBACK_STATUS_TONE, getStatusTone, STATUS_TONES } from "../../../config/ThemeConfig";
import { formatStatus } from "../../../utils/format";
import StatusChip from "../../../components/StatusChip";
import RichText from "./RichText";
import { TotalsText } from "./SchemaForm";
import { asRows, compareRows, countChanges, countFilled, displayText, fieldLabel, FormSection, getSectionValues, isSingleField, sectionAnchor, threadStatus } from "./quotationSchema";

interface SchemaDocumentProps {
    sections: FormSection[];
    values: FormValues;
    showEmpty: boolean;
    // The version to compare with; what changed since then is marked.
    previous?: { version: number; values: FormValues };
    feedbacks?: FeedbacksMap;
    // Shown for every section when feedback can be written, otherwise only where there is some.
    canWriteFeedback?: boolean;
    onOpenFeedback?: (section: string) => void;
}

const newValueSx = { bgcolor: STATUS_TONES.info.bg, color: STATUS_TONES.info.fg, borderRadius: "4px", px: 0.5, textDecoration: "none", boxDecorationBreak: "clone", whiteSpace: "pre-line" };
const oldValueSx = { color: "text.secondary", mr: 0.75, whiteSpace: "pre-line" };

const Value: React.FC<{ field: FieldSchema; value: unknown }> = ({ field, value }) => {
    const text = displayText(field, value);
    if (field.type === "textarea" && typeof value === "string") return <RichText html={value} />;
    if (/^https?:\/\/\S+$/.test(text)) return <Link href={text} target="_blank" rel="noopener noreferrer">{text}</Link>;
    return <>{text}</>;
};

// The current value, and the old one crossed out before it when it changed.
const ComparedValue: React.FC<{ field: FieldSchema; value: unknown; before?: unknown; compared: boolean }> = ({ field, value, before, compared }) => {
    const { t } = useTranslation();
    const text = displayText(field, value);
    const oldText = displayText(field, before);

    if (!compared || text === oldText) return text ? <Value field={field} value={value} /> : <Box component="span" sx={{ color: "text.secondary" }}>—</Box>;

    return (
        <>
            {oldText && <Box component="del" sx={oldValueSx}>{oldText}</Box>}
            <Box component="ins" sx={newValueSx}>{text || t("quotation.document.cleared")}</Box>
        </>
    );
};

const DocumentTable: React.FC<{ section: FormSection; values: FormValues; previous?: FormValues }> = ({ section, values, previous }) => {
    const { t } = useTranslation();
    const rows = compareRows(section.fields, asRows(values[section.name]), previous ? asRows(previous[section.name]) : []);

    return (
        <TableContainer>
            <Table size="small" sx={{ minWidth: section.fields.length * 100 }}>
                <TableHead>
                    <TableRow>
                        {section.fields.map((field) => (
                            <TableCell key={field.name} align={field.type === "number" ? "right" : "left"}>{fieldLabel(field)}</TableCell>
                        ))}
                    </TableRow>
                </TableHead>
                <TableBody>
                    {rows.map((row, index) => (
                        <TableRow key={index} sx={{ "&:last-child td": { border: 0 } }}>
                            {section.fields.map((field, column) => (
                                <TableCell key={field.name} align={field.type === "number" ? "right" : "left"} sx={{ verticalAlign: "top", overflowWrap: "break-word" }}>
                                    {row.change === "removed" ? (
                                        <Box component="del" sx={{ color: "text.secondary" }}>{displayText(field, row.previous?.[field.name])}</Box>
                                    ) : (
                                        <ComparedValue field={field} value={row.current?.[field.name]} before={row.previous?.[field.name]} compared={Boolean(previous)} />
                                    )}
                                    {column === 0 && previous && (row.change === "added" || row.change === "removed") && (
                                        <Typography variant="caption" component="div" sx={{ color: "text.secondary" }}>
                                            {t(row.change === "added" ? "quotation.document.rowAdded" : "quotation.document.rowRemoved")}
                                        </Typography>
                                    )}
                                </TableCell>
                            ))}
                        </TableRow>
                    ))}
                </TableBody>
            </Table>
        </TableContainer>
    );
};

// The form as a document to read: plain text instead of greyed-out inputs.
const SchemaDocument: React.FC<SchemaDocumentProps> = ({ sections, values, showEmpty, previous, feedbacks, canWriteFeedback = false, onOpenFeedback }) => {
    const { t } = useTranslation();

    return (
        <Box sx={{ display: "flex", flexDirection: "column", gap: 1.5 }}>
            {sections.map((section) => {
                const anchor = sectionAnchor(section.name);
                const current = getSectionValues(section, values);
                const before = previous && getSectionValues(section, previous.values);
                const changes = previous ? countChanges(section, values, previous.values) : 0;
                const status = threadStatus(feedbacks?.[section.name]);
                const isEmpty = countFilled(section, values) === 0 && changes === 0;
                const showFeedbackButton = Boolean(onOpenFeedback) && (canWriteFeedback || status !== "none");
                const visible = section.fields.filter((field) =>
                    showEmpty || displayText(field, current[field.name]) !== "" || (before && displayText(field, before[field.name]) !== "")
                );

                return (
                    <Paper
                        key={section.name}
                        component="section"
                        id={anchor}
                        aria-labelledby={`${anchor}-title`}
                        elevation={0}
                        sx={{ border: 1, borderColor: "divider", borderRadius: "12px", scrollMarginTop: { xs: 72, md: 16 }, overflow: "hidden" }}
                    >
                        <Box sx={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 1, px: 2.25, py: 1, minHeight: 48 }}>
                            <Typography id={`${anchor}-title`} variant="h3" component="h2" sx={{ color: isEmpty ? "text.secondary" : undefined }}>{section.label}</Typography>
                            {status !== "none" && (
                                <StatusChip
                                    tone={getStatusTone(status, FEEDBACK_STATUS_TONE)}
                                    label={status === "pending" ? t("quotation.feedback.waiting") : formatStatus(status)}
                                />
                            )}
                            {changes > 0 && previous && <StatusChip tone="info" label={t("quotation.document.changedSince", { version: previous.version })} />}
                            {isEmpty && <Typography variant="body2" sx={{ color: "text.secondary" }}>{t("quotation.document.emptySection")}</Typography>}
                            <Box sx={{ ml: "auto", display: "flex", alignItems: "center", gap: 1 }}>
                                <TotalsText section={section} values={values} />
                                {showFeedbackButton && (
                                    <Button
                                        size="small"
                                        color="inherit"
                                        startIcon={<ChatBubbleOutlineOutlined fontSize="small" />}
                                        aria-label={t("quotation.feedback.title", { label: section.label })}
                                        onClick={() => onOpenFeedback?.(section.name)}
                                    >
                                        {t("quotation.feedback.button")}
                                    </Button>
                                )}
                            </Box>
                        </Box>
                        {(!isEmpty || (showEmpty && section.kind !== "rows")) && (
                            <Box sx={{ borderTop: 1, borderColor: "divider" }}>
                                {section.kind === "rows" ? (
                                    <DocumentTable section={section} values={values} previous={previous?.values} />
                                ) : (
                                    <Box component="dl" sx={{ m: 0, px: 2.25, py: 0.75 }}>
                                        {visible.map((field) => (
                                            <Box
                                                key={field.name}
                                                sx={{
                                                    display: "grid",
                                                    gridTemplateColumns: isSingleField(section) ? "minmax(0, 1fr)" : { xs: "minmax(0, 1fr)", sm: "minmax(120px, 200px) minmax(0, 1fr)" },
                                                    columnGap: 2,
                                                    rowGap: 0.25,
                                                    py: 1,
                                                    "& + &": { borderTop: 1, borderColor: "divider" },
                                                }}
                                            >
                                                {/* A field on its own repeats the card's title. */}
                                                <Typography component="dt" variant="body2" sx={isSingleField(section) ? { display: "none" } : { color: "text.secondary" }}>{fieldLabel(field)}</Typography>
                                                <Typography component="dd" variant="body1" sx={{ m: 0, minWidth: 0, overflowWrap: "anywhere" }}>
                                                    <ComparedValue field={field} value={current[field.name]} before={before?.[field.name]} compared={Boolean(previous)} />
                                                </Typography>
                                            </Box>
                                        ))}
                                    </Box>
                                )}
                            </Box>
                        )}
                    </Paper>
                );
            })}
        </Box>
    );
};

export default SchemaDocument;
