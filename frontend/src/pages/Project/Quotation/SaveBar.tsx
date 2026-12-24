import React from "react";
import { Box, Button, Paper, Typography } from "@mui/material";
import { useTranslation } from "react-i18next";
import { StatusDot } from "../../../components/StatusChip";
import { formatTime } from "../../../utils/format";

interface SaveBarProps {
    dirty: boolean;
    saving: boolean;
    savedAt: Date | null;
    error: string | null;
    saveText: string;
    onSave: () => void;
    onDiscard: () => void;
    // Leaves the editing mode once everything is saved; without it the bar only shows while there is something to save.
    onDone?: () => void;
}

// Stays at the bottom of the screen, so saving never needs a scroll to the end of a long form.
const SaveBar: React.FC<SaveBarProps> = ({ dirty, saving, savedAt, error, saveText, onSave, onDiscard, onDone }) => {
    const { t } = useTranslation();
    if (!dirty && !onDone && !savedAt && !error) return null;

    const status = error
        ? error
        : dirty
            ? t("quotation.saveBar.unsaved")
            : savedAt ? t("quotation.saveBar.saved", { time: formatTime(savedAt) }) : t("quotation.saveBar.noChanges");

    return (
        <Paper
            role="region"
            aria-label={t("quotation.saveBar.label")}
            elevation={4}
            sx={{ position: "sticky", bottom: 12, zIndex: "appBar", mt: 2, px: 2, py: 1.25, borderRadius: "12px", display: "flex", alignItems: "center", flexWrap: "wrap", gap: 1 }}
        >
            <StatusDot tone={error ? "danger" : dirty ? "warning" : "success"} />
            <Typography role="status" variant="body2" sx={{ flex: "1 1 180px", minWidth: 0, color: error ? "error.main" : undefined }}>{status}</Typography>
            <Box sx={{ display: "flex", gap: 1, ml: "auto" }}>
                {dirty ? (
                    <Button color="inherit" onClick={onDiscard} disabled={saving}>{t("quotation.saveBar.discard")}</Button>
                ) : (
                    onDone && <Button color="inherit" variant="outlined" onClick={onDone}>{t("quotation.saveBar.done")}</Button>
                )}
                <Button variant="contained" onClick={onSave} disabled={!dirty} loading={saving}>{saveText}</Button>
            </Box>
        </Paper>
    );
};

export default SaveBar;
