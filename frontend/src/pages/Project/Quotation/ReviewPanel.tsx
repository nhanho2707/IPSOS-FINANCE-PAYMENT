import React, { useState } from "react";
import { Box, Button, Chip, Link, Paper, Tab, Tabs, TextField, Typography } from "@mui/material";
import { useTranslation } from "react-i18next";
import EmptyState from "../../../components/EmptyState";
import StatusChip, { StatusDot } from "../../../components/StatusChip";
import { FeedbacksMap, FeedbackThread, FeedbackThreadEntry, QuotationEvent } from "../../../config/QuotationConfig";
import { FEEDBACK_STATUS_TONE, getStatusTone, StatusTone } from "../../../config/ThemeConfig";
import { formatDateTime, formatStatus } from "../../../utils/format";
import { countPendingThreads, FormSection, ThreadStatus, threadStatus } from "./quotationSchema";

export type ReviewTab = "feedback" | "history";
export type FeedbackFilter = "open" | "all";

interface ReviewPanelProps {
    tab: ReviewTab;
    onTabChange: (tab: ReviewTab) => void;
    filter: FeedbackFilter;
    onFilterChange: (filter: FeedbackFilter) => void;
    sections: FormSection[];
    feedbacks: FeedbacksMap | undefined;
    // The section a new comment is written for.
    writingFor: string | null;
    onWritingForChange: (section: string | null) => void;
    onAddFeedback?: (section: string, content: string) => Promise<void>;
    onAnswer?: (section: string, status: "resolved" | "rejected", content: string) => Promise<void>;
    // Why nothing can be answered right now, when feedback is still open.
    answerHint?: string;
    onGoToSection: (section: string) => void;
    events: QuotationEvent[];
    historyError?: string;
    onRetryHistory: () => void;
}

const Entry: React.FC<{ entry: FeedbackThreadEntry }> = ({ entry }) => {
    const isAnswer = entry.type === "response";
    return (
        <Box sx={{ bgcolor: isAnswer ? "action.selected" : "background.default", borderRadius: "8px", px: 1.25, py: 1, ml: isAnswer ? 2 : 0 }}>
            <Typography variant="caption" component="div" sx={{ color: "text.secondary" }}>
                <Box component="strong" sx={{ color: "text.primary", fontWeight: 600 }}>{entry.user_name || "—"}</Box> · {formatDateTime(entry.created_at)}
            </Typography>
            <Typography variant="body2" sx={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
                {entry.content || (entry.status ? formatStatus(entry.status) : "")}
            </Typography>
        </Box>
    );
};

const Composer: React.FC<{ label: string; placeholder: string; children: (text: string, busy: boolean, run: (action: () => Promise<void>) => void) => React.ReactNode; autoFocus?: boolean }> = ({
    label, placeholder, children, autoFocus,
}) => {
    const [ text, setText ] = useState("");
    const [ busy, setBusy ] = useState(false);

    // The text stays when sending failed, so nothing has to be typed again.
    const run = async (action: () => Promise<void>) => {
        setBusy(true);
        try {
            await action();
            setText("");
        } catch {
            // The page has already shown why.
        } finally {
            setBusy(false);
        }
    };

    return (
        <Box sx={{ display: "flex", flexDirection: "column", gap: 1 }}>
            <TextField
                multiline
                minRows={2}
                fullWidth
                size="small"
                label={label}
                placeholder={placeholder}
                value={text}
                autoFocus={autoFocus}
                onChange={(event) => setText(event.target.value)}
                slotProps={{ htmlInput: { maxLength: 2000 } }}
            />
            <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1 }}>{children(text.trim(), busy, run)}</Box>
        </Box>
    );
};

const ThreadCard: React.FC<{ label: string; thread: FeedbackThread; status: ThreadStatus; onGoTo: () => void; onAnswer?: (status: "resolved" | "rejected", content: string) => Promise<void> }> = ({
    label, thread, status, onGoTo, onAnswer,
}) => {
    const { t } = useTranslation();
    return (
        <Box component="article" aria-label={label} sx={{ border: 1, borderColor: "divider", borderRadius: "10px", p: 1.25, display: "flex", flexDirection: "column", gap: 1 }}>
            <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
                <Link component="button" type="button" variant="body2" onClick={onGoTo} sx={{ fontWeight: 600, textAlign: "left" }}>{label}</Link>
                <Box sx={{ ml: "auto" }}>
                    <StatusChip tone={getStatusTone(status, FEEDBACK_STATUS_TONE)} label={status === "pending" ? t("quotation.feedback.waiting") : formatStatus(status)} />
                </Box>
            </Box>
            {thread.map((entry, index) => <Entry key={entry.id ?? index} entry={entry} />)}
            {status === "pending" && onAnswer && (
                <Composer label={t("quotation.feedback.answer")} placeholder={t("quotation.feedback.responsePlaceholder")}>
                    {(text, busy, run) => (
                        <>
                            <Button size="small" variant="contained" disabled={busy} onClick={() => run(() => onAnswer("resolved", text))}>{t("quotation.feedback.resolve")}</Button>
                            <Button size="small" variant="outlined" color="inherit" disabled={busy} onClick={() => run(() => onAnswer("rejected", text))}>{t("quotation.feedback.reject")}</Button>
                        </>
                    )}
                </Composer>
            )}
        </Box>
    );
};

const EVENT_TONES: Record<string, StatusTone> = {
    submitted: "info",
    fm_confirmed: "brand",
    approved: "success",
    withdrawn: "warning",
    deleted: "danger",
    feedback_added: "warning",
    feedback_answered: "success",
};

const KNOWN_ACTIONS = ["created", "submitted", "fm_confirmed", "approved", "withdrawn", "deleted", "feedback_added", "feedback_answered", "renumbered", "code_changed", "name_changed"];

const History: React.FC<{ events: QuotationEvent[]; sectionLabel: (name: string) => string }> = ({ events, sectionLabel }) => {
    const { t } = useTranslation();

    const describe = (event: QuotationEvent): string => {
        const action = event.action === "created" && event.data?.from_version ? "created_from" : event.action;
        // An action added to the backend later is still listed, by its code.
        if (action !== "created_from" && !KNOWN_ACTIONS.includes(action)) return `${action} · ${t("quotation.header.versionN", { version: event.version })}`;
        return t(`quotation.history.${action}` as "quotation.history.created", {
            version: event.version,
            from: event.data?.from_version ?? "",
            section: event.data?.section ? sectionLabel(event.data.section) : "",
            oldValue: event.data?.from || "—",
            newValue: event.data?.to ?? "",
        } as { version: number });
    };

    return (
        <Box component="ol" sx={{ listStyle: "none", m: 0, p: 0 }}>
            {events.map((event, index) => (
                <Box component="li" key={event.id} sx={{ display: "flex", gap: 1.25 }}>
                    <Box aria-hidden sx={{ display: "flex", flexDirection: "column", alignItems: "center", pt: 0.5 }}>
                        <StatusDot tone={EVENT_TONES[event.action] ?? "neutral"} size={10} />
                        {index < events.length - 1 && <Box sx={{ flex: 1, width: "1px", bgcolor: "divider", mt: 0.5 }} />}
                    </Box>
                    <Box sx={{ pb: 2, minWidth: 0 }}>
                        <Typography variant="caption" component="div" sx={{ color: "text.secondary" }}>{formatDateTime(event.created_at)}</Typography>
                        <Typography variant="body2">
                            {event.user_name && <strong>{event.user_name}</strong>} {describe(event)}
                        </Typography>
                        {event.note && <Typography variant="body2" sx={{ color: "text.secondary", overflowWrap: "anywhere" }}>“{event.note}”</Typography>}
                    </Box>
                </Box>
            ))}
        </Box>
    );
};

// Feedback and history of the quotation, next to the document or in a drawer on narrow screens.
const ReviewPanel: React.FC<ReviewPanelProps> = ({
    tab, onTabChange, filter, onFilterChange, sections, feedbacks, writingFor, onWritingForChange, onAddFeedback, onAnswer, answerHint, onGoToSection, events, historyError, onRetryHistory,
}) => {
    const { t } = useTranslation();

    const sectionLabel = (name: string) => sections.find((section) => section.name === name)?.label ?? name;
    const order = sections.map((section) => section.name);
    const threads = Object.entries(feedbacks ?? {})
        .filter(([, thread]) => thread.length > 0)
        .map(([name, thread]) => ({ name, thread, status: threadStatus(thread) }))
        .sort((a, b) => order.indexOf(a.name) - order.indexOf(b.name));
    const pending = countPendingThreads(feedbacks);
    const shownFilter = pending === 0 ? "all" : filter;
    const shown = threads.filter((item) => shownFilter === "all" || item.status === "pending");

    return (
        <Box>
            <Tabs value={tab} onChange={(_event, value: ReviewTab) => onTabChange(value)} variant="fullWidth" aria-label={t("quotation.panel.label")} sx={{ borderBottom: 1, borderColor: "divider" }}>
                <Tab value="feedback" label={t("quotation.panel.feedback", { n: threads.length })} />
                <Tab value="history" label={t("quotation.panel.history")} />
            </Tabs>

            {tab === "feedback" ? (
                <Box sx={{ p: 1.5, display: "flex", flexDirection: "column", gap: 1.25 }}>
                    {onAddFeedback && writingFor && (
                        <Paper variant="outlined" sx={{ p: 1.25, borderRadius: "10px", borderColor: "primary.main" }}>
                            <Typography variant="body2" sx={{ fontWeight: 600, mb: 1.25 }}>{sectionLabel(writingFor)}</Typography>
                            <Composer key={writingFor} autoFocus label={t("quotation.feedback.new")} placeholder={t("quotation.feedback.writePlaceholder")}>
                                {(text, busy, run) => (
                                    <>
                                        <Button size="small" variant="contained" disabled={!text || busy} onClick={() => run(async () => {
                                            await onAddFeedback(writingFor, text);
                                            onWritingForChange(null);
                                        })}>{t("quotation.feedback.send")}</Button>
                                        <Button size="small" color="inherit" disabled={busy} onClick={() => onWritingForChange(null)}>{t("common.actions.cancel")}</Button>
                                    </>
                                )}
                            </Composer>
                        </Paper>
                    )}

                    {pending > 0 && (
                        <Box sx={{ display: "flex", gap: 0.75 }}>
                            {(["open", "all"] as const).map((value) => (
                                <Chip
                                    key={value}
                                    size="small"
                                    label={value === "open" ? t("quotation.panel.open", { n: pending }) : t("quotation.panel.all", { n: threads.length })}
                                    variant={shownFilter === value ? "filled" : "outlined"}
                                    color={shownFilter === value ? "primary" : "default"}
                                    aria-pressed={shownFilter === value}
                                    onClick={() => onFilterChange(value)}
                                />
                            ))}
                        </Box>
                    )}
                    {pending > 0 && answerHint && <Typography variant="body2" sx={{ color: "text.secondary" }}>{answerHint}</Typography>}

                    {shown.map(({ name, thread, status }) => (
                        <ThreadCard
                            key={name}
                            label={sectionLabel(name)}
                            thread={thread}
                            status={status}
                            onGoTo={() => onGoToSection(name)}
                            onAnswer={onAnswer && ((answer, content) => onAnswer(name, answer, content))}
                        />
                    ))}
                    {threads.length === 0 && !writingFor && (
                        <EmptyState dense title={t("quotation.panel.noFeedback")} description={onAddFeedback ? t("quotation.panel.howToWrite") : undefined} />
                    )}
                </Box>
            ) : (
                <Box sx={{ p: 2 }}>
                    {historyError ? (
                        <EmptyState dense title={historyError} action={<Button variant="outlined" color="inherit" onClick={onRetryHistory}>{t("common.actions.retry")}</Button>} />
                    ) : events.length === 0 ? (
                        <EmptyState dense title={t("quotation.panel.noHistory")} />
                    ) : (
                        <History events={events} sectionLabel={sectionLabel} />
                    )}
                </Box>
            )}
        </Box>
    );
};

export default ReviewPanel;
