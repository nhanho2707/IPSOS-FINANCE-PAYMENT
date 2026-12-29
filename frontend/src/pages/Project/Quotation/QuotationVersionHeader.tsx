import React from "react";
import { Box, Button, MenuItem, Step, StepLabel, Stepper, TextField, Tooltip, Typography } from "@mui/material";
import { Add, ChatBubbleOutlineOutlined, CheckCircleOutlineOutlined, DeleteOutlineOutlined, EditOutlined, History, Link as LinkIcon, Send, Undo } from "@mui/icons-material";
import { EDITABLE_STATUSES, QuotationVersionData } from "../../../config/QuotationConfig";
import { getStatusTone, QUOTATION_STATUS_TONE } from "../../../config/ThemeConfig";
import { formatDate, formatStatus } from "../../../utils/format";
import StatusChip from "../../../components/StatusChip";
import RowActions, { RowActionItem } from "../../../components/Table/RowActions";
import { useTranslation } from "react-i18next";
import i18n from "../../../i18n/i18n";
import { countPendingThreads } from "./quotationSchema";

interface QuotationVersionHeaderProps {
    versions: QuotationVersionData[];
    selectedVersion: QuotationVersionData;
    onSelectVersion: (versionId: number) => void;
    isEditing: boolean;
    // Another version cannot be opened and no step taken while there are unsaved changes.
    hasUnsavedChanges: boolean;
    canMutate: boolean;
    // Submitting and deleting are for whoever created the version, and Admins.
    canManageVersion: boolean;
    canApprove: boolean;
    canConfirm: boolean;
    // Why the draft cannot be submitted yet.
    submitHint?: string;
    compareWith: number | "";
    onCompareChange: (versionId: number | "") => void;
    onOpenFeedback: () => void;
    // Only on screens too narrow for the panel next to the document.
    onOpenHistory?: () => void;
    onEdit: () => void;
    onDelete: () => void;
    onSubmit: () => void;
    onWithdraw: () => void;
    onApprove: () => void;
    onConfirmFm: () => void;
    onNewVersion: () => void;
    onCopyLink: () => void;
}

const STEPS = ["draft", "submitted", "fm_confirmed", "approved"] as const;

const who = (name: string | undefined, date: string | null | undefined) =>
    [name, date ? formatDate(date) : null].filter(Boolean).join(" · ") || "—";

// Who did each step and when, or who the version is waiting on.
const stepCaption = (step: typeof STEPS[number], version: QuotationVersionData, current: number): string => {
    const index = STEPS.indexOf(step);
    const done = index < current;
    const waiting = index === current;
    const pending = countPendingThreads(version.feedbacks);

    switch (step) {
        case "draft":
            return who(version.created_user?.name, version.created_at);
        case "submitted":
            return done ? who(version.submitted_user?.name ?? version.created_user?.name, version.submitted_at) : i18n.t("quotation.header.notSubmitted");
        case "fm_confirmed":
            if (done) return who(version.fm_confirmed_user?.name, version.fm_confirmed_at);
            if (!waiting) return "";
            return pending > 0 ? i18n.t("quotation.header.waitingAnswer", { count: pending }) : i18n.t("quotation.header.waitingFm");
        case "approved":
            return done ? who(version.approved_user?.name, version.approved_at) : waiting ? i18n.t("quotation.header.waitingApproval") : "";
    }
};

// A button and, when it cannot be used, the reason in plain sight rather than in a tooltip.
const ActionWithHint: React.FC<{ hint?: string; children: React.ReactElement }> = ({ hint, children }) => (
    <Box sx={{ display: "flex", flexDirection: "column", alignItems: { xs: "flex-start", sm: "flex-end" }, gap: 0.25 }}>
        {children}
        {hint && <Typography variant="caption" sx={{ color: "text.secondary", maxWidth: 280, textAlign: { sm: "right" } }}>{hint}</Typography>}
    </Box>
);

const QuotationVersionHeader: React.FC<QuotationVersionHeaderProps> = ({
    versions,
    selectedVersion,
    onSelectVersion,
    isEditing,
    hasUnsavedChanges,
    canMutate,
    canManageVersion,
    canApprove,
    canConfirm,
    submitHint,
    compareWith,
    onCompareChange,
    onOpenFeedback,
    onOpenHistory,
    onEdit,
    onDelete,
    onSubmit,
    onWithdraw,
    onApprove,
    onConfirmFm,
    onNewVersion,
    onCopyLink,
}) => {
    const { t } = useTranslation();
    const status = selectedVersion.status;
    const isDraft = EDITABLE_STATUSES.includes(status);
    // A draft is still being worked on; once submitted, every step up to the current status is done.
    const activeStep = isDraft ? 0 : Math.max(0, STEPS.indexOf(status as typeof STEPS[number])) + 1;
    const pending = countPendingThreads(selectedVersion.feedbacks);
    const others = versions.filter((version) => version.id !== selectedVersion.id);

    const primaryAction = (() => {
        if (canMutate && isDraft) {
            const hint = !canManageVersion ? t("quotation.header.notYours") : hasUnsavedChanges ? t("quotation.header.saveFirst") : submitHint;
            return (
                <ActionWithHint hint={hint}>
                    <Button variant="contained" startIcon={<Send />} onClick={onSubmit} disabled={Boolean(hint)}>{t("quotation.header.submit")}</Button>
                </ActionWithHint>
            );
        }
        if (canApprove && status === "fm_confirmed") {
            return (
                <ActionWithHint hint={selectedVersion.created_by_me ? t("quotation.header.ownVersion") : undefined}>
                    <Button variant="contained" startIcon={<CheckCircleOutlineOutlined />} onClick={onApprove} disabled={selectedVersion.created_by_me}>{t("quotation.header.approve")}</Button>
                </ActionWithHint>
            );
        }
        if (canConfirm && status === "submitted") {
            const hint = hasUnsavedChanges ? t("quotation.header.saveFirst") : pending > 0 ? t("quotation.header.waitingAnswer", { count: pending }) : undefined;
            return (
                <ActionWithHint hint={hint}>
                    <Button variant="contained" startIcon={<CheckCircleOutlineOutlined />} onClick={onConfirmFm} disabled={Boolean(hint)}>{t("quotation.header.confirmFm")}</Button>
                </ActionWithHint>
            );
        }
        return null;
    })();

    const menuItems: RowActionItem[] = [
        { label: t("quotation.header.history"), icon: History, onClick: () => onOpenHistory?.(), hidden: !onOpenHistory },
        { label: t("quotation.header.newVersion"), icon: Add, onClick: onNewVersion, hidden: !canMutate, disabled: hasUnsavedChanges },
        { label: t("quotation.header.withdrawDraft"), icon: Undo, onClick: onWithdraw, hidden: !canMutate || status !== "submitted" },
        { label: t("quotation.header.withdrawSubmitted"), icon: Undo, onClick: onWithdraw, hidden: !canMutate || status !== "fm_confirmed" },
        { label: t("quotation.header.deleteDraft"), icon: DeleteOutlineOutlined, tone: "danger", onClick: onDelete, hidden: !canMutate || !canManageVersion || status !== "draft", disabled: hasUnsavedChanges },
    ];

    return (
        <Box component="section" aria-label={t("quotation.header.label")} sx={{ border: 1, borderColor: "divider", borderRadius: "12px", bgcolor: "background.paper" }}>
            <Box sx={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 1.5, px: 2.5, py: 1.75 }}>
                <Tooltip title={hasUnsavedChanges ? t("quotation.header.saveFirst") : ""}>
                    <TextField
                        select
                        size="small"
                        label={t("quotation.header.version")}
                        value={selectedVersion.id}
                        disabled={hasUnsavedChanges}
                        onChange={(event) => onSelectVersion(Number(event.target.value))}
                        sx={{ width: 160 }}
                        slotProps={{ select: { renderValue: () => t("quotation.header.versionN", { version: selectedVersion.version }) } }}
                    >
                        {versions.map((version) => (
                            <MenuItem key={version.id} value={version.id} sx={{ display: "flex", justifyContent: "space-between", gap: 2 }}>
                                <span>{t("quotation.header.versionN", { version: version.version })}</span>
                                <StatusChip label={formatStatus(version.status)} tone={getStatusTone(version.status, QUOTATION_STATUS_TONE)} />
                            </MenuItem>
                        ))}
                    </TextField>
                </Tooltip>
                <StatusChip label={formatStatus(status)} tone={getStatusTone(status, QUOTATION_STATUS_TONE)} />
                {isEditing && <Typography variant="body2" sx={{ color: "text.secondary" }}>{t("quotation.header.editing")}</Typography>}
                {pending > 0 && (
                    <Button size="small" color="warning" variant="outlined" startIcon={<ChatBubbleOutlineOutlined fontSize="small" />} onClick={onOpenFeedback}>
                        {t("quotation.header.openFeedback", { count: pending })}
                    </Button>
                )}

                <Box sx={{ ml: { sm: "auto" }, display: "flex", alignItems: "flex-start", flexWrap: "wrap", gap: 1 }}>
                    {!isEditing && others.length > 0 && (
                        <TextField
                            select
                            size="small"
                            label={t("quotation.header.compareWith")}
                            value={compareWith}
                            onChange={(event) => onCompareChange(event.target.value === "" ? "" : Number(event.target.value))}
                            sx={{ width: 170 }}
                            slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }}
                        >
                            <MenuItem value="">{t("quotation.header.compareNone")}</MenuItem>
                            {others.map((version) => (
                                <MenuItem key={version.id} value={version.id}>{t("quotation.header.versionN", { version: version.version })}</MenuItem>
                            ))}
                        </TextField>
                    )}
                    {!isDraft && (
                        <Button variant="outlined" color="inherit" startIcon={<LinkIcon />} onClick={onCopyLink}>{t("quotation.header.copyLink")}</Button>
                    )}
                    {canMutate && isDraft && !isEditing && (
                        <Button variant="outlined" color="inherit" startIcon={<EditOutlined />} onClick={onEdit}>{t("quotation.header.edit")}</Button>
                    )}
                    {menuItems.some((item) => !item.hidden) && (
                        // RowActions fills its table cell; here it should only take the width of its button.
                        <Box sx={{ display: "inline-flex", alignItems: "center", height: 40 }}>
                            <RowActions menuLabel={t("quotation.header.more")} items={menuItems} />
                        </Box>
                    )}
                    {primaryAction}
                </Box>
            </Box>

            <Box sx={{ px: 2.5, pt: 2, pb: 2.25, borderTop: 1, borderColor: "divider" }}>
                <Stepper activeStep={activeStep} alternativeLabel>
                    {STEPS.map((step) => (
                        <Step key={step}>
                            <StepLabel
                                optional={
                                    <Typography variant="caption" component="div" sx={{ color: "text.secondary", textAlign: "center", px: 0.5 }}>
                                        {stepCaption(step, selectedVersion, activeStep)}
                                    </Typography>
                                }
                                sx={{ "& .MuiStepLabel-label": { typography: "body2", fontWeight: 500 } }}
                            >
                                {t(`quotation.header.steps.${step}`)}
                            </StepLabel>
                        </Step>
                    ))}
                </Stepper>
            </Box>
        </Box>
    );
};

export default QuotationVersionHeader;
