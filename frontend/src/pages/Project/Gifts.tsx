import { Alert, AlertTitle, Box, Button, Checkbox, Stack, Tooltip, Typography } from "@mui/material";
import { useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { GiftForm, GiftStatus, IMPORT_SAMPLE_HEADERS, missingImportColumns, OfflineGiftBulkSendResult, OfflineImportResult, OfflineProjectRespondentData, toImportRows } from "../../config/OfflineProjectRespondentFieldsConfig";
import { ColumnFormat } from "../../config/ColumnConfig";
import ResourceTable from "../../components/Table/ResourceTable";
import CellStack from "../../components/Table/CellStack";
import ProviderBadge from "../../components/ProviderBadge";
import GiftRespondentDialog from "../../components/Gifts/GiftRespondentDialog";
import VoucherQrDialog from "../../components/Gifts/VoucherQrDialog";
import VoucherQrHistoryDrawer from "../../components/Gifts/VoucherQrHistoryDrawer";
import RowActions from "../../components/Table/RowActions";
import BulkActionBar from "../../components/Table/BulkActionBar";
import EmptyState from "../../components/EmptyState";
import ProjectPageActions from "../../components/ProjectPageActions";
import axios from "axios";
import * as XLSX from "xlsx";
import ConfirmDialog from "../../components/Dialogs/ConfirmDialog";
import useDialog from "../../hook/useDialog";
import { useProjectContext } from "../../hook/useProjectContext";
import { MAX_CONSECUTIVE_GIFT_FAILURES, useOfflineProjectRespondents } from "../../hook/useOfflineProjectRespondents";
import { openVoucherQr } from "../../hook/useVoucherQrViews";
import { Add, DeleteOutlineOutlined, EditOutlined, FileDownloadOutlined, FileUploadOutlined, HistoryOutlined, QrCode2Outlined, StopCircleOutlined } from "@mui/icons-material";
import CardGiftcardIcon from '@mui/icons-material/CardGiftcard';
import StatusChip from "../../components/StatusChip";
import { getStatusTone, TRANSACTION_STATUS_TONE } from "../../config/ThemeConfig";
import { useToast } from "../../contexts/ToastContext";
import { formatDateTime, formatMoney, formatNumber, formatPhone, formatStatus } from "../../utils/format";
import { Trans, useTranslation } from "react-i18next";
import i18n from "../../i18n/i18n";
import { exportFileName, projectScope } from "../../utils/exportFile";

const MAX_FAILURES_SHOWN = 30;

const GIFT_STATUSES: GiftStatus[] = ["pending", "success", "failed", "refused"];

const GIFT_TAB_VALUES: (GiftStatus | "all")[] = ["all", ...GIFT_STATUSES];

// File names stay English in both languages, with the words of the tabs.
const EXPORT_STATUS_NAMES: Record<GiftStatus, string> = { pending: "pending", success: "sent", failed: "failed", refused: "refused" };

const giftStatusLabel = (status: GiftStatus): string => i18n.t(`gifts.status.${status}`);

interface BulkSendProgress {
    done: number,
    total: number,
    success: number,
    failed: number
};

interface BulkSendOutcome {
    result: OfflineGiftBulkSendResult,
    total: number
};

const BulkSendResultBanner: React.FC<{ outcome: BulkSendOutcome; onClose: () => void }> = ({ outcome, onClose }) => {
    const { t } = useTranslation();
    const { result: { results, stoppedOnFailures }, total } = outcome;
    const failures = results.filter(r => !r.success);
    const successCount = results.length - failures.length;
    const notSent = total - results.length;
    const severity = failures.length === 0 && notSent === 0 ? "success" : successCount === 0 ? "error" : "warning";

    return (
        <Alert severity={severity} onClose={onClose}>
            <AlertTitle>{t("gifts.bulkResult.title", { count: total, n: formatNumber(total), sent: formatNumber(successCount) })}</AlertTitle>
            {stoppedOnFailures && (
                <Typography variant="body2">
                    {t("gifts.bulkResult.stopped", { count: notSent, n: formatNumber(notSent), max: MAX_CONSECUTIVE_GIFT_FAILURES })}
                </Typography>
            )}
            {!stoppedOnFailures && notSent > 0 && (
                <Typography variant="body2">
                    {t("gifts.bulkResult.userStopped", { count: notSent, n: formatNumber(notSent) })}
                </Typography>
            )}
            {failures.length > 0 && (
                <Box component="ul" sx={{ m: 0, mt: 0.5, pl: 2.5, typography: "body2" }}>
                    {failures.slice(0, MAX_FAILURES_SHOWN).map(f => (
                        <li key={f.row.id}>{f.row.respondent_id} ({f.row.phone_number}): {f.message || t("gifts.bulkResult.failedFallback")}</li>
                    ))}
                    {failures.length > MAX_FAILURES_SHOWN && (
                        <li>{t("gifts.bulkResult.more", { count: failures.length - MAX_FAILURES_SHOWN, n: formatNumber(failures.length - MAX_FAILURES_SHOWN) })}</li>
                    )}
                </Box>
            )}
        </Alert>
    );
};

const TEST_PROJECT_STATUSES = ["in coming", "on hold"];

const ImportResultBanner: React.FC<{ result: OfflineImportResult; onClose: () => void }> = ({ result, onClose }) => {
    const { t } = useTranslation();

    return (
        <Alert severity="warning" onClose={onClose}>
            <AlertTitle>
                {t("gifts.importResult.title", { count: result.imported, n: formatNumber(result.imported), live: formatNumber(result.live), test: formatNumber(result.test) })}
            </AlertTitle>
            <Typography variant="body2">
                {t("gifts.importResult.testNote")}
                {result.projectStatus && TEST_PROJECT_STATUSES.includes(result.projectStatus) && (
                    <>
                        {" "}
                        <Trans i18nKey="gifts.importResult.projectIs" values={{ status: formatStatus(result.projectStatus) }} components={{ b: <b /> }} />
                    </>
                )}
            </Typography>
            <Typography variant="body2" sx={{ mt: 0.5 }}>
                {t("gifts.importResult.rule")}
            </Typography>
        </Alert>
    );
};

const Gifts: React.FC = () => {
    const { projectId, project } = useProjectContext();
    const { showToast } = useToast();
    const { t } = useTranslation();

    const { openDialog, closeDialog, dialogProps } = useDialog();

    const { offineProjectRespondents, removeProjectRespondent, addRespondent, updateRespondent, offlineTransactionSending, bulkOfflineTransactionSending, fetchAllPendingProjectRespondents, importOfflineProjectRespondents, loading: loadingOfflineProjectRespondents, error: errorOfflineProjectRespondents, message: messageOfflineProjectRespondents, page, rowsPerPage, searchTerm, total, setSearchTerm, setPage, setRowsPerPage, statusFilter, setStatusFilter, statusCounts, qrEnabled, exportRespondents } = useOfflineProjectRespondents(projectId);
    const [ loadingRowId, setLoadingRowId ] = useState<string | null>(null);

    const [ selectedRows, setSelectedRows ] = useState<Record<number, OfflineProjectRespondentData>>({});
    const [ loadingSelectAllPending, setLoadingSelectAllPending ] = useState<boolean>(false);
    const [ bulkProgress, setBulkProgress ] = useState<BulkSendProgress | null>(null);
    const [ bulkOutcome, setBulkOutcome ] = useState<BulkSendOutcome | null>(null);
    const [ importOutcome, setImportOutcome ] = useState<OfflineImportResult | null>(null);
    const [ qrRow, setQrRow ] = useState<OfflineProjectRespondentData | null>(null);
    const [ exporting, setExporting ] = useState(false);
    const [ historyOpen, setHistoryOpen ] = useState(false);
    const [ formOpen, setFormOpen ] = useState(false);
    const [ editing, setEditing ] = useState<OfflineProjectRespondentData | null>(null);
    const [ stopRequested, setStopRequested ] = useState<boolean>(false);
    const stopBulkRef = useRef<boolean>(false);

    const selectedCount = Object.keys(selectedRows).length;
    const bulkSending = bulkProgress !== null;
    const pendingRowsOnPage = offineProjectRespondents.filter(r => r.status === 'pending');
    const selectedOnPageCount = pendingRowsOnPage.filter(r => selectedRows[r.id]).length;

    const fileInputRef = useRef<HTMLInputElement | null>(null);

    // Where the notification about a reached limit leads to: everything that person opened, in all projects.
    const [ searchParams, setSearchParams ] = useSearchParams();
    const historyOfUser = Number(searchParams.get("qr_by")) || undefined;

    const closeHistory = () => {
        setHistoryOpen(false);
        if (historyOfUser) setSearchParams((params) => { params.delete("qr_by"); return params; }, { replace: true });
    };

    const openVoucher = useCallback((respondentId: number, reason?: string) => openVoucherQr(projectId, respondentId, reason), [projectId]);

    // Rows sent one by one (or changed elsewhere) must not be sent again by the next bulk run.
    useEffect(() => {
        const notPendingIds = offineProjectRespondents.filter(r => r.status !== 'pending').map(r => r.id);

        if (notPendingIds.length === 0) return;

        setSelectedRows(prev => {
            if (!notPendingIds.some(id => prev[id])) return prev;

            const next = { ...prev };
            notPendingIds.forEach(id => delete next[id]);
            return next;
        });
    }, [offineProjectRespondents]);

    const handleRemoveConfirmDialog = async (row: OfflineProjectRespondentData) => {
        try{
            await removeProjectRespondent(projectId, row);
        } catch(error){
            console.error('Failed to remove respondent', error);
            showToast(t(axios.isAxiosError(error) && error.response?.status === 409 ? "gifts.remove.onlyPending" : "gifts.remove.failed"), "error");
        }finally{
            closeDialog();
        }
    }

    const handleRemoveClick = (row: OfflineProjectRespondentData) => {
        openDialog({
            title: t("gifts.remove.title"),
            tone: "danger",
            confirmText: t("gifts.remove.confirm"),
            message: t("gifts.remove.message", { id: row.respondent_id }),
            showConfirmButton: true,
            onConfirm: () => handleRemoveConfirmDialog(row)
        });
    }

    const openForm = (row: OfflineProjectRespondentData | null) => {
        setEditing(row);
        setFormOpen(true);
    };

    const handleSaveGift = async (gift: GiftForm) => {
        const summary = { phone: formatPhone(gift.phone_number), amount: formatMoney(gift.gift_amount) };

        if (!editing) {
            await addRespondent(gift);
            showToast(t("gifts.form.added", summary));
            return;
        }

        const updated = await updateRespondent(editing.id, gift);
        // The selection holds copies; the bulk total must not add up the old amount.
        setSelectedRows((current) => (current[updated.id] ? { ...current, [updated.id]: updated } : current));
        showToast(t("gifts.form.saved", summary));
    };

    const handleSendGiftClick = async (row: OfflineProjectRespondentData) => {
        try
        {
            setLoadingRowId(row.respondent_id);
            await offlineTransactionSending(projectId, row);
        }catch(error){
            console.error('Failed to send gift', error);
        } finally {
            setLoadingRowId(null);
        }
    }

    const handleToggleRow = (row: OfflineProjectRespondentData) => {
        setSelectedRows(prev => {
            const next = { ...prev };

            if (next[row.id]) {
                delete next[row.id];
            } else {
                next[row.id] = row;
            }

            return next;
        });
    }

    const handleTogglePage = () => {
        const allSelected = pendingRowsOnPage.length > 0 && selectedOnPageCount === pendingRowsOnPage.length;

        setSelectedRows(prev => {
            const next = { ...prev };

            pendingRowsOnPage.forEach(r => {
                if (allSelected) {
                    delete next[r.id];
                } else {
                    next[r.id] = r;
                }
            });

            return next;
        });
    }

    const handleSelectAllPending = async () => {
        try
        {
            setLoadingSelectAllPending(true);

            const rows = await fetchAllPendingProjectRespondents();

            setSelectedRows(Object.fromEntries(rows.map(r => [r.id, r])));

            if (rows.length === 0) {
                showToast(t("gifts.toast.noPending"), "info");
            }
        } catch(error){
            console.error('Failed to fetch pending respondents', error);
            showToast(t("gifts.toast.pendingLoadFailed"), "error");
        } finally {
            setLoadingSelectAllPending(false);
        }
    }

    const handleBulkSendConfirm = async (rows: OfflineProjectRespondentData[]) => {
        stopBulkRef.current = false;
        setStopRequested(false);
        setBulkOutcome(null);
        setBulkProgress({ done: 0, total: rows.length, success: 0, failed: 0 });

        try
        {
            const bulkResult = await bulkOfflineTransactionSending(
                rows,
                (done, result) => setBulkProgress(prev => prev && ({
                    ...prev,
                    done,
                    success: prev.success + (result.success ? 1 : 0),
                    failed: prev.failed + (result.success ? 0 : 1)
                })),
                () => stopBulkRef.current
            );

            setSelectedRows({});
            setBulkOutcome({ result: bulkResult, total: rows.length });
        } catch(error){
            console.error('Failed to send gifts', error);
            showToast(t("gifts.toast.unexpectedStop"), "error");
        } finally {
            setBulkProgress(null);
        }
    }

    const handleStopBulkSend = () => {
        stopBulkRef.current = true;
        setStopRequested(true);
    }

    const handleBulkSendClick = () => {
        const rows = Object.values(selectedRows).filter(r => r.status === 'pending');

        if (rows.length === 0) return;

        openDialog({
            title: t("gifts.send.title"),
            confirmText: t("gifts.send.confirm", { count: rows.length, n: formatNumber(rows.length) }),
            message: t("gifts.send.message", { count: rows.length, n: formatNumber(rows.length), amount: formatMoney(rows.reduce((sum, row) => sum + (Number(row.price_level) || 0), 0)) }),
            showConfirmButton: true,
            onConfirm: () => handleBulkSendConfirm(rows)
        });
    }

    const columns: ColumnFormat[] = [
        {
            label: "",
            name: "select",
            type: "boolean",
            align: "center",
            width: 48,
            renderHeader: () => (
                <Checkbox
                    size="small"
                    checked={pendingRowsOnPage.length > 0 && selectedOnPageCount === pendingRowsOnPage.length}
                    indeterminate={selectedOnPageCount > 0 && selectedOnPageCount < pendingRowsOnPage.length}
                    disabled={bulkSending || pendingRowsOnPage.length === 0}
                    onChange={handleTogglePage}
                    slotProps={{ input: { 'aria-label': t("gifts.columns.selectPage") } }}
                />
            ),
            renderCell: (row: OfflineProjectRespondentData) => (
                <Checkbox
                    size="small"
                    checked={Boolean(selectedRows[row.id])}
                    disabled={bulkSending || row.status !== 'pending'}
                    onChange={() => handleToggleRow(row)}
                    slotProps={{ input: { 'aria-label': t("gifts.columns.selectRow", { id: row.respondent_id }) } }}
                />
            )
        },
        {
            label: t("gifts.columns.respondent"),
            name: "respondent_id",
            type: "string",
            flex: 1.8,
            renderCell: (row: OfflineProjectRespondentData) => (
                <CellStack
                    primary={row.respondent_id}
                    secondary={formatPhone(row.phone_number)}
                    title={[
                        row.respondent_id,
                        t("gifts.columns.giftPhone", { phone: formatPhone(row.phone_number) }),
                        row.respondent_phone_number && t("gifts.columns.surveyPhone", { phone: formatPhone(row.respondent_phone_number) }),
                        row.email && t("gifts.columns.email", { email: row.email }),
                    ].filter(Boolean).join(" · ")}
                    numeric
                />
            )
        },
        {
            label: t("gifts.columns.interviewer"),
            name: "employee_id",
            type: "string",
            flex: 1.4,
            renderCell: (row: OfflineProjectRespondentData) => (
                <CellStack
                    primary={row.employee_name || row.employee_id || "—"}
                    secondary={[row.employee_name && row.employee_id, row.province_name].filter(Boolean).join(" · ") || undefined}
                />
            )
        },
        {
            label: t("gifts.columns.addedBy"),
            name: "created_by",
            type: "string",
            flex: 1.4,
            renderCell: (row: OfflineProjectRespondentData) => row.created_by ? (
                <CellStack
                    primary={row.created_by}
                    secondary={row.note || formatDateTime(row.created_at)}
                    title={[
                        t("gifts.columns.added", { name: row.created_by, time: formatDateTime(row.created_at) }),
                        row.edited_by && t("gifts.columns.edited", { name: row.edited_by, time: formatDateTime(row.edited_at) }),
                        row.note,
                    ].filter(Boolean).join(" · ")}
                />
            ) : "—"
        },
        {
            label: t("gifts.columns.channel"),
            name: "channel",
            type: "string",
            flex: 1.4,
            renderCell: (row: OfflineProjectRespondentData) => (
                <Box sx={{ minWidth: 0 }}>
                    <ProviderBadge provider={row.channel} />
                    {row.delivery_method && (
                        <Typography variant="caption" component="div" sx={{ color: "text.secondary" }}>{t(`gifts.delivery.${row.delivery_method}`)}</Typography>
                    )}
                    {row.delivery_method === "email" && row.email && (
                        <Typography variant="body2" noWrap title={row.email}>{row.email}</Typography>
                    )}
                </Box>
            )
        },
        {
            label: t("gifts.columns.amount"),
            name: "price_level",
            type: "number",
            align: "right",
            width: 112,
            renderCell: (row: OfflineProjectRespondentData) => (
                <Box component="span" sx={{ fontVariantNumeric: "tabular-nums" }}>{formatMoney(row.price_level)}</Box>
            )
        },
        {
            label: t("gifts.columns.status"),
            name: "status",
            type: "string",
            width: 176,
            renderCell: (row: OfflineProjectRespondentData) => (
                <Box sx={{ minWidth: 0 }}>
                    <Stack direction="row" spacing={0.5} sx={{ alignItems: "center" }}>
                        <StatusChip
                            label={GIFT_STATUSES.includes(row.status) ? giftStatusLabel(row.status) : row.status}
                            tone={getStatusTone(row.status, TRANSACTION_STATUS_TONE)}
                        />
                        {row.environment === "test" && (
                            <Tooltip title={t("gifts.test.hint")}>
                                <span><StatusChip label={t("gifts.test.chip")} tone="info" /></span>
                            </Tooltip>
                        )}
                    </Stack>
                    {row.status === "failed" && row.status_label && (
                        <Tooltip title={row.status_label} placement="top-start">
                            <Typography
                                variant="caption"
                                component="div"
                                sx={{ mt: 0.25, color: "error.main", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
                            >
                                {row.status_label}
                            </Typography>
                        </Tooltip>
                    )}
                </Box>
            )
        },
        {
            label: "",
            name: "actions",
            type: "menu",
            align: "right",
            width: 148,
            renderAction: (row: OfflineProjectRespondentData) => {
                const isPending = row.status === 'pending';

                return (
                    <RowActions
                        menuLabel={t("gifts.columns.actionsFor", { id: row.respondent_id })}
                        primary={isPending ? (
                            <Button
                                onClick={() => handleSendGiftClick(row)}
                                size="small"
                                startIcon={<CardGiftcardIcon />}
                                loading={loadingRowId === row.respondent_id}
                                loadingPosition="start"
                                variant="outlined"
                                color="inherit"
                                disabled={bulkSending}
                                sx={{ whiteSpace: 'nowrap', flexShrink: 0 }}
                            >
                                {t("gifts.send.one")}
                            </Button>
                        ) : row.can_show_qr && (
                            <Button size="small" variant="outlined" color="inherit" startIcon={<QrCode2Outlined />} onClick={() => setQrRow(row)} sx={{ whiteSpace: "nowrap", flexShrink: 0 }}>
                                {t("gifts.qr.show")}
                            </Button>
                        )}
                        items={[
                            { label: t("gifts.form.edit"), icon: EditOutlined, onClick: () => openForm(row), hidden: !row.can_edit, disabled: bulkSending },
                            {
                                label: t("gifts.remove.menu"),
                                icon: DeleteOutlineOutlined,
                                tone: "danger",
                                onClick: () => handleRemoveClick(row),
                                disabled: !isPending || bulkSending,
                                disabledReason: !isPending ? t("gifts.remove.onlyPending") : undefined,
                            },
                        ]}
                    />
                )
            }
        }
    ];

    const handleSearchChange = (value: string) => {
        setSearchTerm(value.toLocaleLowerCase());
        setPage(0);
    }

    const handleChangePage = (_event: React.MouseEvent<HTMLButtonElement> | null, newPage: number) => {
        setPage(newPage)
    }

    const handleChangeRowsPerPage = (event: React.ChangeEvent<HTMLInputElement>) => {
        setRowsPerPage(parseInt(event.target.value, 10));
        setPage(0);
    };

    const handleImportFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0];
        if (!file) return;

        try {
            const data = await file.arrayBuffer();
            const workbook = XLSX.read(data);
            const sheetName = workbook.SheetNames[0];
            const worksheet = workbook.Sheets[sheetName];

            const sheetRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(worksheet, {
                defval: ""
            });

            const headers = sheetRows.length ? Object.keys(sheetRows[0]) : [];

            const missingColumns = missingImportColumns(headers);

            if (sheetRows.length && missingColumns.length > 0) {
                showToast(t("gifts.toast.missingColumns", { columns: missingColumns.join(", ") }), "error");
                return;
            }

            const rows = toImportRows(sheetRows, headers);

            if (!rows.length) {
                showToast(t("gifts.toast.noRows"), "error");
                return;
            }

            setImportOutcome(null);
            const result = await importOfflineProjectRespondents(rows);
            setImportOutcome(result.test > 0 ? result : null);
        } catch (error) {
            console.error("Import error:", error);
        } finally {
            event.target.value = "";
        }

    };

    // Only headers on the first sheet: example rows there could be imported, and paid, by mistake.
    const downloadSample = () => {
        const book = XLSX.utils.book_new();
        const sheet = XLSX.utils.aoa_to_sheet([IMPORT_SAMPLE_HEADERS]);
        sheet["!cols"] = IMPORT_SAMPLE_HEADERS.map(() => ({ wch: 20 }));
        XLSX.utils.book_append_sheet(book, sheet, "Respondents");

        const guide = XLSX.utils.aoa_to_sheet([
            ["PhoneNumber", t("gifts.sample.phone")],
            ["Amount", t("gifts.sample.amount")],
            ["Channel", t("gifts.sample.channel")],
            ["DeliveryMethod", t(qrEnabled ? "gifts.sample.delivery" : "gifts.sample.deliveryWithoutQr")],
            ["Email", t("gifts.sample.email")],
            ["", t("gifts.sample.optional")],
        ]);
        guide["!cols"] = [{ wch: 18 }, { wch: 100 }];
        XLSX.utils.book_append_sheet(book, guide, "Guide");
        XLSX.writeFile(book, "gift_import_sample.xlsx");
    };

    const handleExport = async () => {
        const list = statusFilter === "all" ? "gift_recipients" : `gift_recipients_${EXPORT_STATUS_NAMES[statusFilter]}`;
        setExporting(true);
        try {
            await exportRespondents(exportFileName(list, { scope: projectScope({ id: projectId, internal_code: project?.internal_code }) }));
        } catch (error) {
            showToast(t("gifts.export.failed", { error: error instanceof Error ? error.message : String(error) }), "error");
        } finally {
            setExporting(false);
        }
    };

    const openImport = () => fileInputRef.current?.click();

    const selectedTotal = Object.values(selectedRows).reduce((sum, row) => sum + (Number(row.price_level) || 0), 0);

    const showStatus = (value: string) => {
        setStatusFilter(GIFT_TAB_VALUES.find(tabValue => tabValue === value) ?? "all");
        setPage(0);
    };

    const allCount = statusCounts ? Object.values(statusCounts).reduce((sum, count) => sum + count, 0) : undefined;
    const failedCount = statusCounts?.failed ?? 0;

    // Exceptions first: failed gifts need someone to look at them, so they are announced above the list.
    const failedBanner = failedCount > 0 && statusFilter !== "failed" ? (
        <Alert
            severity="warning"
            action={<Button color="inherit" size="small" onClick={() => showStatus("failed")}>{t("gifts.banner.showFailed")}</Button>}
        >
            {t(searchTerm ? "gifts.banner.failedSearch" : "gifts.banner.failed", { count: failedCount, n: formatNumber(failedCount) })}
        </Alert>
    ) : null;

    const bulkBar = (selectedCount > 0 || bulkSending) ? (
        <BulkActionBar
            label={t("gifts.bulk.selected", { count: selectedCount, n: formatNumber(selectedCount) })}
            summary={selectedTotal > 0 ? t("gifts.bulk.total", { amount: formatMoney(selectedTotal) }) : undefined}
            onClear={() => setSelectedRows({})}
            extra={
                <Button size="small" onClick={handleSelectAllPending} loading={loadingSelectAllPending}>
                    {t("gifts.bulk.selectAllPending")}
                </Button>
            }
            progress={bulkProgress ? {
                value: bulkProgress.total > 0 ? (bulkProgress.done / bulkProgress.total) * 100 : 0,
                label: t("gifts.bulk.progress", {
                    count: bulkProgress.total,
                    n: formatNumber(bulkProgress.total),
                    done: formatNumber(bulkProgress.done),
                    sent: formatNumber(bulkProgress.success),
                    failed: formatNumber(bulkProgress.failed),
                }),
            } : undefined}
            actions={bulkSending ? (
                <Button
                    size="small"
                    color="error"
                    variant="outlined"
                    startIcon={<StopCircleOutlined />}
                    disabled={stopRequested}
                    onClick={handleStopBulkSend}
                >
                    {stopRequested ? t("gifts.send.stopping") : t("gifts.send.stop")}
                </Button>
            ) : (
                <Button size="small" variant="contained" startIcon={<CardGiftcardIcon />} onClick={handleBulkSendClick}>
                    {t("gifts.send.bulk")}
                </Button>
            )}
        />
    ) : null;

    return (
        <>
            <ProjectPageActions>
                <Button color="inherit" startIcon={<FileDownloadOutlined />} onClick={downloadSample}>
                    {t("gifts.sample.button")}
                </Button>
                <Button variant="outlined" color="inherit" startIcon={<FileUploadOutlined />} onClick={openImport}>
                    {t("gifts.import")}
                </Button>
                <Button variant="outlined" color="inherit" startIcon={<Add />} onClick={() => openForm(null)}>
                    {t("gifts.form.add")}
                </Button>
            </ProjectPageActions>
            <input
                type="file"
                accept=".xlsx,.xls"
                ref={fileInputRef}
                style={{ display: "none" }}
                onChange={handleImportFile}
            />

            <ResourceTable
                columns={columns}
                data={offineProjectRespondents}
                actionStatus={{
                    type: 'import',
                    loading: loadingOfflineProjectRespondents,
                    error: errorOfflineProjectRespondents,
                    message: messageOfflineProjectRespondents
                }}
                page = {page}
                rowsPerPage = {rowsPerPage}
                total = {total}
                onPageChange={handleChangePage}
                onRowsPerPageChange={handleChangeRowsPerPage}
                stickyColumns={{ first: true, last: true }}
                tabs={GIFT_TAB_VALUES.map(tabValue => ({
                    value: tabValue,
                    label: tabValue === "all" ? t("gifts.all") : giftStatusLabel(tabValue),
                    count: tabValue === "all" ? allCount : statusCounts?.[tabValue],
                    alert: tabValue === "failed",
                }))}
                tab={statusFilter}
                onTabChange={showStatus}
                search={{
                    placeholder: t("gifts.searchPlaceholder"),
                    defaultValue: searchTerm,
                    onChange: handleSearchChange,
                }}
                toolbarActions={selectedCount === 0 && !bulkSending && (
                    <>
                        <Button size="small" color="inherit" startIcon={<FileDownloadOutlined />} loading={exporting} loadingPosition="start" disabled={total === 0} onClick={handleExport}>
                            {t("gifts.export.button")}
                        </Button>
                        <Button size="small" color="inherit" startIcon={<HistoryOutlined />} onClick={() => setHistoryOpen(true)}>
                            {t("gifts.qrHistory.button")}
                        </Button>
                        <Button size="small" color="inherit" onClick={handleSelectAllPending} loading={loadingSelectAllPending}>
                            {t("gifts.bulk.selectAllPending")}
                        </Button>
                    </>
                )}
                bulkBar={bulkBar}
                banner={(bulkOutcome || importOutcome || failedBanner) && (
                    <Stack spacing={1}>
                        {importOutcome && <ImportResultBanner result={importOutcome} onClose={() => setImportOutcome(null)} />}
                        {bulkOutcome && <BulkSendResultBanner outcome={bulkOutcome} onClose={() => setBulkOutcome(null)} />}
                        {failedBanner}
                    </Stack>
                )}
                emptyState={searchTerm ? (
                    <EmptyState
                        title={t("gifts.empty.notFound")}
                        description={statusFilter !== "all"
                            ? t("gifts.empty.nothingMatchesIn", { term: searchTerm, status: giftStatusLabel(statusFilter).toLowerCase() })
                            : t("gifts.empty.nothingMatches", { term: searchTerm })}
                    />
                ) : statusFilter !== "all" ? (
                    <EmptyState title={t(`gifts.emptyTab.${statusFilter}`)} />
                ) : (
                    <EmptyState
                        title={t("gifts.empty.noneTitle")}
                        description={t("gifts.empty.noneDescription")}
                        action={
                            <Button variant="outlined" color="inherit" startIcon={<FileUploadOutlined />} onClick={openImport}>
                                {t("gifts.import")}
                            </Button>
                        }
                    />
                )}
            />

            <GiftRespondentDialog open={formOpen} respondent={editing} qrEnabled={qrEnabled} onSave={handleSaveGift} onClose={() => setFormOpen(false)} />

            <VoucherQrDialog respondent={qrRow} openVoucher={openVoucher} onClose={() => setQrRow(null)} />

            <VoucherQrHistoryDrawer
                open={historyOpen || historyOfUser !== undefined}
                projectId={historyOfUser === undefined ? projectId : undefined}
                userId={historyOfUser}
                onClose={closeHistory}
            />

            <ConfirmDialog {...dialogProps} />
        </>
    )
}

export default Gifts;
