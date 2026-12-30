import React, { useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useSearchParams } from "react-router-dom";
import { Alert, Box, Button, Drawer, IconButton, MenuItem, Paper, Skeleton, Tab, Tabs, TextField, Typography, useMediaQuery } from "@mui/material";
import { CalculateOutlined, Close } from "@mui/icons-material";
import { useTranslation } from "react-i18next";
import { useProjectContext } from "../../../hook/useProjectContext";
import { useQuotation } from "../../../hook/useQuotation";
import { useQuotationSchema } from "../../../hook/useQuotationSchema";
import { useQuotationHistory } from "../../../hook/useQuotationHistory";
import { useOperations } from "../../../hook/useOperations";
import { useUnsavedChanges } from "../../../hook/useUnsavedChanges";
import useDialog from "../../../hook/useDialog";
import { useAuth } from "../../../contexts/AuthContext";
import { useToast } from "../../../contexts/ToastContext";
import ConfirmDialog from "../../../components/Dialogs/ConfirmDialog";
import FormDialog from "../../../components/Dialogs/FormDialog";
import EmptyState from "../../../components/EmptyState";
import StatusChip from "../../../components/StatusChip";
import { EDITABLE_STATUSES, FEEDBACK_STATUS, FormValues } from "../../../config/QuotationConfig";
import { hasRole, ROLE_ACCESS } from "../../../config/RoleConfig";
import { getStatusTone, QUOTATION_STATUS_TONE } from "../../../config/ThemeConfig";
import { formatNumber, formatStatus } from "../../../utils/format";
import QuotationVersionHeader from "./QuotationVersionHeader";
import SchemaDocument from "./SchemaDocument";
import SchemaForm from "./SchemaForm";
import SectionOutline, { OutlineItem } from "./SectionOutline";
import ReviewPanel, { FeedbackFilter, ReviewTab } from "./ReviewPanel";
import SaveBar from "./SaveBar";
import EstimateCostTable, { EstimateCostNode, normalizeNodes } from "./EstimateCostTable";
import { createDefaultEstimateCost } from "./EstimateCostTemplate";
import {
    asRecord, countChanges, countFilled, countPendingThreads, countRequired, fingerprint, getSectionValues, isBlank, missingFields,
    placeProjectValues, PROJECT_TYPE_FIELD, PROJECT_TYPES, withProjectType, sectionAnchor, selectedOption, threadStatus, toSections, withoutBlankRows,
} from "./quotationSchema";

type PageTab = "general" | "operations" | "cost";

const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));

const Quotation: React.FC = () => {
    const { projectId, project, refreshProject } = useProjectContext();
    const [ searchParams ] = useSearchParams();
    const { user } = useAuth();
    const { showToast } = useToast();
    const { t } = useTranslation();
    const { openDialog, dialogProps } = useDialog();

    const canMutate = hasRole(user?.role, ROLE_ACCESS.quotationMutate);
    const canApprove = hasRole(user?.role, ROLE_ACCESS.quotationApprove);
    const canReview = hasRole(user?.role, ROLE_ACCESS.quotationReview);

    const {
        actionState, loaded, versions, selectedVersion, selectVersion, fetchVersions, createVersion, cloneVersion, saveDraft, deleteVersion,
        submitVersion, confirmFmVersion, approveVersion, withdrawVersion, addFeedback, answerFeedback,
    } = useQuotation(projectId);
    const versionId = selectedVersion?.id;
    const { schema, operationsSchema, actionState: schemaState, loadForVersion, loadForProjectType } = useQuotationSchema(projectId, selectedVersion);
    const { operations, actionState: operationsState, saveOperations } = useOperations(projectId, versionId);

    const commentCount = Object.values(selectedVersion?.feedbacks ?? {}).reduce((sum, thread) => sum + thread.length, 0);
    const { events, actionState: historyState, fetchEvents } = useQuotationHistory(
        projectId, `${versions.length}-${versionId}-${selectedVersion?.status}-${commentCount}`
    );

    const [ tab, setTab ] = useState<PageTab>("general");
    const [ showEmpty, setShowEmpty ] = useState(false);
    const [ compareWith, setCompareWith ] = useState<number | "">("");

    const sections = useMemo(() => toSections(schema ?? []), [schema]);
    const operationsSections = useMemo(() => toSections(operationsSchema, t("quotation.operations.targets")), [operationsSchema, t]);

    // ---- Opening the page: the version from the link, or what the user has to look at ----
    const openedFromLink = useRef(false);
    useEffect(() => {
        if (openedFromLink.current || versions.length === 0) return;
        openedFromLink.current = true;
        const linked = versions.find((version) => version.id === Number(searchParams.get("version")));
        const waiting = canReview ? versions.find((version) => version.status === FEEDBACK_STATUS) : undefined;
        const target = linked ?? waiting;
        if (target) selectVersion(target.id);
    }, [versions, searchParams, canReview, selectVersion]);

    // ---- Editing a draft ----
    const baseline = useMemo(() => placeProjectValues(sections, selectedVersion?.quotation_data), [sections, selectedVersion?.quotation_data]);
    const [ draft, setDraft ] = useState<FormValues | null>(null);
    const [ editRequested, setEditRequested ] = useState(false);
    const [ expanded, setExpanded ] = useState<string[]>([]);
    const [ saving, setSaving ] = useState(false);
    const [ savedAt, setSavedAt ] = useState<Date | null>(null);
    const [ saveError, setSaveError ] = useState<string | null>(null);

    const isEditing = draft !== null;
    const isDraftStatus = EDITABLE_STATUSES.includes(selectedVersion?.status ?? "");
    const dirty = useMemo(() => draft !== null && fingerprint(draft) !== fingerprint(baseline), [draft, baseline]);
    const values = draft ?? baseline;

    const resetEditing = () => {
        setDraft(null);
        setSavedAt(null);
        setSaveError(null);
    };

    useEffect(resetEditing, [versionId]);

    // A new version is edited straight away, but its form arrives a moment after the version itself.
    useEffect(() => {
        if (!editRequested || !schema || !canMutate || !isDraftStatus) return;
        setEditRequested(false);
        setTab("general");
        setCompareWith("");
        setExpanded(sections.filter((section, index) => index === 0 || missingFields(section, baseline).length > 0).map((section) => section.name));
        setDraft(baseline);
    }, [editRequested, schema, canMutate, isDraftStatus, sections, baseline]);

    // Without a project type the template shows no field at all, so the type is asked for first.
    const needsProjectType = schema !== null && sections.length === 0;

    const chooseProjectType = (type: string) => {
        setDraft(withProjectType(values, type));
        loadForProjectType(type);
    };

    // The form of a newly chosen type can have sections the values were not sorted into yet.
    const hadSections = useRef(false);
    useEffect(() => {
        if (sections.length > 0 && !hadSections.current) {
            setDraft((current) => current && placeProjectValues(sections, current));
            setExpanded(sections.slice(0, 1).map((section) => section.name));
        }
        hadSections.current = sections.length > 0;
    }, [sections]);

    const handleSaveDraft = async () => {
        if (!draft) return;
        setSaving(true);
        setSaveError(null);
        try {
            const version = await saveDraft(withoutBlankRows(sections, draft));
            setSavedAt(new Date());
            // Keeps what was typed while the request was on its way.
            setDraft((current) => (current === draft ? placeProjectValues(sections, version.quotation_data) : current));
        } catch (error) {
            setSaveError(errorText(error));
        } finally {
            setSaving(false);
        }
    };

    const confirmDiscard = (onDiscard: () => void) => openDialog({
        title: t("quotation.discard.title"),
        message: t("quotation.discard.message"),
        confirmText: t("quotation.discard.confirm"),
        tone: "danger",
        showConfirmButton: true,
        onConfirm: onDiscard,
    });

    const handleFormChange = (next: FormValues, field: string) => {
        if (field !== PROJECT_TYPE_FIELD) {
            setDraft(next);
            return;
        }

        const section = sections.find((item) => item.fields.some((child) => child.name === field));
        if (!section) return;
        const type = selectedOption(getSectionValues(section, next)[field], [])?.label;
        const apply = () => {
            setDraft(next);
            if (type) loadForProjectType(type);
        };

        if (isBlank(getSectionValues(section, values)[field])) apply();
        else openDialog({
            title: t("quotation.form.confirmChange"),
            message: t("quotation.form.projectTypeChange"),
            confirmText: t("quotation.form.confirmType", { type }),
            showConfirmButton: true,
            onConfirm: apply,
        });
    };

    // ---- Operations and estimated cost: one document, edited by the Field Manager until the version is approved ----
    const canEditOperations = canReview && Boolean(selectedVersion) && !selectedVersion?.operations_locked;
    const operationsBaseline = useMemo((): FormValues => {
        const data = asRecord(operations?.operations_data);
        return Array.isArray(data.estimate_cost) ? { ...data, estimate_cost: normalizeNodes(data.estimate_cost) } : data;
    }, [operations]);
    const [ operationsValues, setOperationsValues ] = useState<FormValues>({});
    const [ savingOperations, setSavingOperations ] = useState(false);
    const [ operationsSavedAt, setOperationsSavedAt ] = useState<Date | null>(null);
    const [ operationsError, setOperationsError ] = useState<string | null>(null);

    useEffect(() => setOperationsValues(operationsBaseline), [operationsBaseline]);
    useEffect(() => {
        setOperationsSavedAt(null);
        setOperationsError(null);
    }, [versionId]);

    const operationsDirty = canEditOperations && fingerprint(operationsValues) !== fingerprint(operationsBaseline);
    const estimateCost = Array.isArray(operationsValues.estimate_cost) ? (operationsValues.estimate_cost as EstimateCostNode[]) : [];
    const hasCost = "estimate_cost" in operationsValues && (estimateCost.length > 0 || canEditOperations);

    useEffect(() => {
        if (!hasCost) setTab((current) => (current === "cost" ? "operations" : current));
    }, [hasCost]);

    const handleSaveOperations = async () => {
        const missing = operationsSections.flatMap((section) => missingFields(section, operationsValues));
        if (missing.length > 0) {
            setOperationsError(t("quotation.operations.missing", { fields: missing.map((field) => field.label).join(", ") }));
            return;
        }
        setSavingOperations(true);
        setOperationsError(null);
        try {
            await saveOperations(operationsValues);
            setOperationsSavedAt(new Date());
        } catch (error) {
            setOperationsError(errorText(error));
        } finally {
            setSavingOperations(false);
        }
    };

    const hasUnsavedChanges = dirty || operationsDirty;
    const leaving = useUnsavedChanges(hasUnsavedChanges);

    // ---- Workflow steps ----
    const run = async (action: () => Promise<unknown>, success?: string) => {
        try {
            await action();
            if (success) showToast(success);
        } catch (error) {
            showToast(errorText(error), "error");
        }
    };

    const version = selectedVersion?.version ?? 0;

    const handleSubmit = () => openDialog({
        title: t("quotation.page.submit.title"),
        confirmText: t("quotation.page.submit.confirm"),
        message: t("quotation.page.submit.message", { version }),
        showConfirmButton: true,
        onConfirm: () => run(async () => {
            await submitVersion();
            resetEditing();
        }, t("quotation.done.submitted", { version })),
    });

    const handleApprove = () => openDialog({
        title: t("quotation.page.approve.title"),
        confirmText: t("quotation.page.approve.confirm"),
        message: t("quotation.page.approve.message"),
        showConfirmButton: true,
        onConfirm: () => run(async () => {
            await approveVersion();
            await refreshProject();
        }, t("quotation.done.approved", { version })),
    });

    const handleConfirmFm = () => openDialog({
        title: t("quotation.page.confirmFm.title"),
        confirmText: t("quotation.page.confirmFm.confirm"),
        message: t("quotation.page.confirmFm.message"),
        showConfirmButton: true,
        onConfirm: () => run(confirmFmVersion, t("quotation.done.confirmed", { version })),
    });

    const handleDelete = () => openDialog({
        title: t("quotation.page.delete.title"),
        confirmText: t("quotation.page.delete.confirm"),
        message: t("quotation.page.delete.message", { version }),
        tone: "danger",
        showConfirmButton: true,
        onConfirm: () => run(async () => {
            resetEditing();
            await deleteVersion();
        }, t("quotation.done.deleted", { version })),
    });

    const [ withdrawing, setWithdrawing ] = useState(false);
    const [ reason, setReason ] = useState("");
    const [ cloning, setCloning ] = useState(false);
    const [ cloneSource, setCloneSource ] = useState<number | "">("");

    const handleWithdraw = async () => {
        await run(() => withdrawVersion(reason.trim()), t("quotation.done.withdrawn", { version }));
        setWithdrawing(false);
    };

    const handleClone = async () => {
        if (cloneSource === "") return;
        await run(async () => {
            await cloneVersion(cloneSource);
            setEditRequested(true);
        });
        setCloning(false);
    };

    const handleCreate = () => run(async () => {
        await createVersion({});
        setEditRequested(true);
    });

    const handleCopyLink = () => {
        const url = `${window.location.origin}${window.location.pathname}?version=${versionId}`;
        navigator.clipboard.writeText(url)
            .then(() => showToast(t("quotation.page.linkCopied", { version })))
            .catch(() => showToast(t("quotation.page.copyFailed"), "error"));
    };

    // ---- Feedback and history: beside the document when there is room, otherwise in a drawer ----
    const hasRoom = useMediaQuery("(min-width:1360px)");
    const panelInline = hasRoom && !isEditing;
    const [ drawerOpen, setDrawerOpen ] = useState(false);
    const [ panelTab, setPanelTab ] = useState<ReviewTab>("feedback");
    const [ filter, setFilter ] = useState<FeedbackFilter>("open");
    const [ writingFor, setWritingFor ] = useState<string | null>(null);

    const feedbacks = selectedVersion?.feedbacks;
    const canDiscuss = selectedVersion?.status === FEEDBACK_STATUS;
    const canWriteFeedback = canReview && canDiscuss;

    useEffect(() => setWritingFor(null), [versionId, canWriteFeedback]);

    const openPanel = (nextTab: ReviewTab) => {
        setPanelTab(nextTab);
        if (!panelInline) setDrawerOpen(true);
    };

    const openFeedback = (section?: string) => {
        if (section && canWriteFeedback) setWritingFor(section);
        setFilter(section && threadStatus(feedbacks?.[section]) !== "pending" ? "all" : "open");
        openPanel("feedback");
    };

    // Shows the error and passes it on, so the text that was typed is kept.
    const sendComment = async (action: () => Promise<unknown>, success: string) => {
        try {
            await action();
            showToast(success);
        } catch (error) {
            showToast(errorText(error), "error");
            throw error;
        }
    };

    const goToSection = (section: string) => {
        setDrawerOpen(false);
        setTab("general");
        if (isEditing) setExpanded((current) => (current.includes(section) ? current : [...current, section]));
        const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        requestAnimationFrame(() => document.getElementById(sectionAnchor(section))?.scrollIntoView({ behavior: calm ? "auto" : "smooth", block: "start" }));
    };

    // ---- What the page shows ----
    if (!loaded) {
        return (
            <Box aria-busy sx={{ display: "flex", flexDirection: "column", gap: 2 }}>
                <Skeleton variant="rounded" height={150} />
                <Skeleton variant="rounded" height={320} />
            </Box>
        );
    }

    if (!selectedVersion) {
        return (
            <Paper elevation={0} sx={{ border: 1, borderColor: "divider", borderRadius: "12px" }}>
                {actionState.error ? (
                    <EmptyState title={actionState.message || t("quotation.errors.versions")} action={<Button variant="outlined" color="inherit" onClick={fetchVersions}>{t("common.actions.retry")}</Button>} />
                ) : (
                    <EmptyState
                        title={t("quotation.none.title")}
                        description={canMutate ? t("quotation.none.create") : t("quotation.none.wait")}
                        action={canMutate && <Button variant="contained" onClick={handleCreate} loading={actionState.loading}>{t("quotation.header.newVersion")}</Button>}
                    />
                )}
            </Paper>
        );
    }

    const compared = isEditing ? undefined : versions.find((item) => item.id === compareWith && item.id !== versionId);
    const previous = compared && { version: compared.version, values: placeProjectValues(sections, compared.quotation_data) };
    const changeCount = previous ? sections.reduce((sum, section) => sum + countChanges(section, values, previous.values), 0) : 0;

    // Settings and the open versions share the code and the name; a version can still carry others until it is approved.
    const identityOf = (field: string) => String(asRecord(baseline.project_information)[field] ?? baseline[field] ?? "").trim();
    const code = identityOf("internal_code");
    // The project gets the name in capitals; one that differs in nothing else is the same name.
    const name = identityOf("project_name").toUpperCase();
    const differences = selectedVersion.status === "approved" || !project ? [] : [
        code && project.internal_code && code !== project.internal_code && t("quotation.document.otherCode", { code, projectCode: project.internal_code }),
        name && project.project_name && name !== project.project_name.trim().toUpperCase() && t("quotation.document.otherName", { name, projectName: project.project_name }),
    ].filter(Boolean);

    const missingCount = isDraftStatus ? sections.reduce((sum, section) => sum + missingFields(section, values).length, 0) : 0;
    const requiredCount = sections.reduce((sum, section) => sum + countRequired(section, values), 0);
    const pendingCount = countPendingThreads(feedbacks);
    const emptyCount = sections.reduce((sum, section) => sum + (section.kind === "rows" ? 0 : section.fields.length - countFilled(section, values)), 0);

    const outline = sections.map((section): OutlineItem => {
        const missing = isDraftStatus ? missingFields(section, values).length : 0;
        const changes = previous ? countChanges(section, values, previous.values) : 0;
        const base = { name: section.name, label: section.label };

        if (missing > 0) return { ...base, tone: "danger", status: t("quotation.outline.missing"), badge: t("quotation.outline.missingN", { n: missing }) };
        if (threadStatus(feedbacks?.[section.name]) === "pending") return { ...base, tone: "warning", status: t("quotation.outline.pending"), badge: changes > 0 ? t("quotation.outline.changed") : undefined };
        const filled = countFilled(section, values) > 0;
        return {
            ...base,
            tone: filled ? "success" : "neutral",
            status: t(filled ? "quotation.outline.filled" : "quotation.outline.empty"),
            badge: changes > 0 ? t("quotation.outline.changed") : undefined,
        };
    });

    const legend: React.ComponentProps<typeof SectionOutline>["legend"] = [
        { tone: "success", label: t("quotation.outline.filled") },
        ...(isDraftStatus ? [{ tone: "danger" as const, label: t("quotation.outline.missing") }] : []),
        ...(pendingCount > 0 ? [{ tone: "warning" as const, label: t("quotation.outline.pending") }] : []),
        { tone: "neutral", label: t("quotation.outline.empty") },
    ];

    const outlineSummary = isDraftStatus && requiredCount > 0
        ? t("quotation.outline.required", { filled: requiredCount - missingCount, total: requiredCount })
        : [t("quotation.outline.sections", { count: sections.length }), pendingCount > 0 && t("quotation.outline.withFeedback", { count: pendingCount })].filter(Boolean).join(" · ");

    const panel = (
        <ReviewPanel
            tab={panelTab}
            onTabChange={setPanelTab}
            filter={filter}
            onFilterChange={setFilter}
            sections={sections}
            feedbacks={feedbacks}
            writingFor={writingFor}
            onWritingForChange={setWritingFor}
            onAddFeedback={canWriteFeedback ? (section, content) => sendComment(() => addFeedback(section, content), t("quotation.done.feedback")) : undefined}
            onAnswer={canMutate && canDiscuss ? (section, status, content) => sendComment(() => answerFeedback(section, status, content), t("quotation.done.answered")) : undefined}
            answerHint={canMutate && isDraftStatus ? t("quotation.panel.answerAfterSubmit") : canReview && canDiscuss ? t("quotation.panel.waitingForResearcher") : undefined}
            onGoToSection={goToSection}
            events={events}
            historyError={historyState.error ? historyState.message : undefined}
            onRetryHistory={fetchEvents}
        />
    );

    return (
        <>
            <QuotationVersionHeader
                versions={versions}
                selectedVersion={selectedVersion}
                onSelectVersion={(id) => {
                    selectVersion(id);
                    if (id === compareWith) setCompareWith("");
                }}
                isEditing={isEditing}
                hasUnsavedChanges={hasUnsavedChanges}
                canMutate={canMutate}
                canManageVersion={selectedVersion.created_by_me || hasRole(user?.role, ROLE_ACCESS.quotationManageAll)}
                canApprove={canApprove}
                canConfirm={canReview}
                submitHint={!schema ? t("quotation.header.loadingForm") : needsProjectType ? t("quotation.header.chooseType") : missingCount > 0 ? t("quotation.header.missingFields", { count: missingCount }) : undefined}
                compareWith={compared ? compareWith : ""}
                onCompareChange={(id) => {
                    setCompareWith(id);
                    setTab("general");
                }}
                onOpenFeedback={() => openFeedback()}
                onOpenHistory={panelInline ? undefined : () => openPanel("history")}
                onEdit={() => setEditRequested(true)}
                onDelete={handleDelete}
                onSubmit={handleSubmit}
                onWithdraw={() => {
                    setReason("");
                    setWithdrawing(true);
                }}
                onApprove={handleApprove}
                onConfirmFm={handleConfirmFm}
                onNewVersion={() => {
                    setCloneSource(selectedVersion.id);
                    setCloning(true);
                }}
                onCopyLink={handleCopyLink}
            />

            <Tabs value={tab === "cost" && !hasCost ? "operations" : tab} onChange={(_event, next: PageTab) => setTab(next)} aria-label={t("quotation.page.tabsLabel")} sx={{ borderBottom: 1, borderColor: "divider", mt: 1.5, mb: 2 }}>
                <Tab value="general" label={t("quotation.page.tabs.general")} />
                <Tab value="operations" label={t("quotation.page.tabs.operations")} />
                {hasCost && <Tab value="cost" label={t("quotation.page.tabs.estimatedCost")} />}
            </Tabs>

            {tab === "general" && (schemaState.error && !schema ? (
                <EmptyState title={schemaState.message ?? ""} action={<Button variant="outlined" color="inherit" onClick={loadForVersion}>{t("common.actions.retry")}</Button>} />
            ) : !schema ? (
                <Skeleton variant="rounded" height={320} />
            ) : needsProjectType ? (
                <Paper role="tabpanel" elevation={0} sx={{ border: 1, borderColor: "divider", borderRadius: "12px" }}>
                    <EmptyState
                        title={t("quotation.type.title")}
                        description={canMutate ? t("quotation.type.choose") : t("quotation.type.wait")}
                        action={canMutate && (
                            <Box sx={{ display: "flex", flexWrap: "wrap", justifyContent: "center", gap: 1 }}>
                                {PROJECT_TYPES.map((type) => (
                                    <Button key={type} variant="outlined" color="inherit" disabled={schemaState.loading} onClick={() => chooseProjectType(type)}>{type}</Button>
                                ))}
                            </Box>
                        )}
                    />
                </Paper>
            ) : (
                <Box role="tabpanel" sx={{ display: "grid", gridTemplateColumns: { xs: "minmax(0, 1fr)", md: `210px minmax(0, 1fr)${panelInline ? " 320px" : ""}` }, gap: 2.5, alignItems: "start" }}>
                    <Box sx={{ minWidth: 0, height: { md: "100%" } }}>
                        <SectionOutline
                            items={outline}
                            summary={outlineSummary}
                            progress={isEditing && requiredCount > 0 ? ((requiredCount - missingCount) / requiredCount) * 100 : undefined}
                            legend={legend}
                            onSelect={goToSection}
                        />
                    </Box>

                    <Box sx={{ minWidth: 0 }}>
                        {differences.length > 0 && (
                            <Alert severity="warning" sx={{ mb: 1.5, overflowWrap: "anywhere" }}>
                                {differences.map((difference, index) => <Box key={index}>{difference}</Box>)}
                            </Alert>
                        )}
                        {isEditing ? (
                            <>
                                <Box sx={{ display: "flex", justifyContent: "flex-end", mb: 1 }}>
                                    <Button size="small" color="inherit" onClick={() => setExpanded(expanded.length === sections.length ? [] : sections.map((section) => section.name))}>
                                        {t(expanded.length === sections.length ? "quotation.form.collapseAll" : "quotation.form.expandAll")}
                                    </Button>
                                </Box>
                                <SchemaForm
                                    sections={sections}
                                    values={draft}
                                    expanded={expanded}
                                    onToggle={(section) => setExpanded((current) => (current.includes(section) ? current.filter((name) => name !== section) : [...current, section]))}
                                    onChange={handleFormChange}
                                />
                                <SaveBar
                                    dirty={dirty}
                                    saving={saving}
                                    savedAt={savedAt}
                                    error={saveError}
                                    saveText={t("quotation.saveBar.saveDraft")}
                                    onSave={handleSaveDraft}
                                    onDiscard={() => confirmDiscard(() => {
                                        setDraft(baseline);
                                        setSaveError(null);
                                        loadForVersion();
                                    })}
                                    onDone={resetEditing}
                                />
                            </>
                        ) : (
                            <>
                                {previous && (
                                    <Alert severity="info" icon={false} sx={{ mb: 1.5 }} onClose={() => setCompareWith("")}>
                                        {changeCount > 0
                                            ? t("quotation.document.changes", { count: changeCount, version, other: previous.version })
                                            : t("quotation.document.noChanges", { version, other: previous.version })}
                                    </Alert>
                                )}
                                {emptyCount > 0 && (
                                    <Box sx={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 1, mb: 1 }}>
                                        <Typography variant="body2" sx={{ color: "text.secondary" }}>
                                            {showEmpty ? t("quotation.document.showingEmpty") : t("quotation.document.hiddenEmpty", { count: emptyCount, n: formatNumber(emptyCount) })}
                                        </Typography>
                                        <Button size="small" onClick={() => setShowEmpty(!showEmpty)}>{t(showEmpty ? "quotation.document.hideEmpty" : "quotation.document.showEmpty")}</Button>
                                    </Box>
                                )}
                                <SchemaDocument
                                    sections={sections}
                                    values={values}
                                    showEmpty={showEmpty}
                                    previous={previous}
                                    feedbacks={feedbacks}
                                    canWriteFeedback={canWriteFeedback}
                                    onOpenFeedback={openFeedback}
                                />
                            </>
                        )}
                    </Box>

                    {panelInline && (
                        <Paper component="aside" aria-label={t("quotation.panel.label")} elevation={0} sx={{ border: 1, borderColor: "divider", borderRadius: "12px", position: "sticky", top: 16, maxHeight: "calc(100vh - 32px)", overflowY: "auto" }}>
                            {panel}
                        </Paper>
                    )}
                </Box>
            ))}

            {tab !== "general" && operationsState.error && operationsState.type === "fetch" && <Alert severity="error" sx={{ mb: 1.5 }}>{operationsState.message}</Alert>}
            {tab !== "general" && canReview && selectedVersion.operations_locked && <Alert severity="info" sx={{ mb: 1.5 }}>{t("quotation.operations.locked")}</Alert>}

            {tab === "operations" && (
                <Box role="tabpanel">
                    {operationsSections.length === 0 ? (
                        <EmptyState title={t("quotation.operations.noFields")} />
                    ) : canEditOperations ? (
                        <SchemaForm
                            sections={operationsSections}
                            values={operationsValues}
                            disabled={savingOperations || operationsState.loading}
                            expanded={operationsSections.map((section) => section.name)}
                            onChange={setOperationsValues}
                        />
                    ) : operations ? (
                        <SchemaDocument sections={operationsSections} values={operationsValues} showEmpty />
                    ) : !operationsState.loading && (
                        <EmptyState title={t("quotation.operations.none")} description={t("quotation.operations.noneHint")} />
                    )}
                    {canEditOperations && !hasCost && (
                        <Button
                            variant="outlined"
                            startIcon={<CalculateOutlined />}
                            onClick={() => {
                                setOperationsValues((current) => ({ ...current, estimate_cost: createDefaultEstimateCost() }));
                                setTab("cost");
                            }}
                            sx={{ mt: 2 }}
                        >
                            {t("quotation.page.generateCost")}
                        </Button>
                    )}
                </Box>
            )}

            {tab === "cost" && hasCost && (
                <Box role="tabpanel">
                    <EstimateCostTable
                        value={estimateCost}
                        isEditing={canEditOperations}
                        onChange={(nodes) => setOperationsValues((current) => ({ ...current, estimate_cost: nodes }))}
                    />
                    {canEditOperations && (
                        <Button
                            size="small"
                            color="inherit"
                            sx={{ mt: 1 }}
                            onClick={() => openDialog({
                                title: t("quotation.page.loadTemplateTitle"),
                                message: t("quotation.page.loadTemplateMessage"),
                                showConfirmButton: true,
                                tone: "danger",
                                confirmText: t("quotation.page.reset"),
                                onConfirm: () => setOperationsValues((current) => ({ ...current, estimate_cost: createDefaultEstimateCost() })),
                            })}
                        >
                            {t("quotation.page.loadTemplate")}
                        </Button>
                    )}
                </Box>
            )}

            {tab !== "general" && canEditOperations && (
                <SaveBar
                    dirty={operationsDirty}
                    saving={savingOperations}
                    savedAt={operationsSavedAt}
                    error={operationsError}
                    saveText={t("quotation.page.save")}
                    onSave={handleSaveOperations}
                    onDiscard={() => confirmDiscard(() => {
                        setOperationsValues(operationsBaseline);
                        setOperationsError(null);
                    })}
                />
            )}

            <Drawer
                anchor="right"
                open={drawerOpen && !panelInline}
                onClose={() => setDrawerOpen(false)}
                slotProps={{ paper: { role: "dialog", "aria-modal": true, "aria-label": t("quotation.panel.label"), sx: { width: { xs: "100%", sm: 420 } } } }}
            >
                <Box sx={{ display: "flex", justifyContent: "flex-end", px: 1, pt: 1 }}>
                    <IconButton aria-label={t("common.actions.close")} onClick={() => setDrawerOpen(false)}><Close fontSize="small" /></IconButton>
                </Box>
                {panel}
            </Drawer>

            <ConfirmDialog {...dialogProps} />

            <ConfirmDialog
                open={leaving.asking}
                title={t("quotation.leave.title")}
                message={t("quotation.leave.message")}
                confirmText={t("quotation.leave.confirm")}
                cancelText={t("quotation.leave.stay")}
                tone="danger"
                onClose={leaving.stay}
                onConfirm={leaving.leave}
            />

            <FormDialog
                open={withdrawing}
                title={t("quotation.page.withdraw.title")}
                description={t(selectedVersion.status === "fm_confirmed" ? "quotation.page.withdraw.toSubmitted" : "quotation.page.withdraw.toDraft")}
                submitText={t("quotation.page.withdraw.confirm")}
                loading={actionState.loading}
                onClose={() => setWithdrawing(false)}
                onSubmit={handleWithdraw}
            >
                <TextField
                    fullWidth
                    multiline
                    minRows={2}
                    label={t("quotation.page.withdraw.reason")}
                    value={reason}
                    onChange={(event) => setReason(event.target.value)}
                    slotProps={{ htmlInput: { maxLength: 500 } }}
                />
            </FormDialog>

            <FormDialog
                open={cloning}
                title={t("quotation.page.newVersionTitle")}
                description={t("quotation.page.newVersionHint")}
                submitText={t("quotation.page.submitNew")}
                loading={actionState.loading}
                onClose={() => setCloning(false)}
                onSubmit={handleClone}
            >
                <TextField select fullWidth label={t("quotation.page.copyFrom")} value={cloneSource} onChange={(event) => setCloneSource(Number(event.target.value))}>
                    {versions.map((item) => (
                        <MenuItem key={item.id} value={item.id}>
                            <Box component="span" sx={{ mr: 1 }}>{t("quotation.page.versionN", { version: item.version })}</Box>
                            <StatusChip label={formatStatus(item.status)} tone={getStatusTone(item.status, QUOTATION_STATUS_TONE)} />
                        </MenuItem>
                    ))}
                </TextField>
            </FormDialog>
        </>
    );
};

// Starts over for another project and for a link opened from the page itself, such as a notification about a version.
const QuotationPage: React.FC = () => {
    const { projectId } = useProjectContext();
    const { key } = useLocation();

    return <Quotation key={`${projectId}-${key}`} />;
};

export default QuotationPage;
