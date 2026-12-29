import React, { useState } from "react";
import { Alert, Box, Button, Checkbox, TextField, Typography } from "@mui/material";
import { DatePicker } from "@mui/x-date-pickers/DatePicker";
import { BlockOutlined, ContentPasteSearchOutlined, Undo } from "@mui/icons-material";
import dayjs, { Dayjs } from "dayjs";
import { useTranslation } from "react-i18next";
import ConfirmDialog from "../../components/Dialogs/ConfirmDialog";
import FormDialog from "../../components/Dialogs/FormDialog";
import EmptyState from "../../components/EmptyState";
import BulkActionBar from "../../components/Table/BulkActionBar";
import CellStack from "../../components/Table/CellStack";
import ResourceTable from "../../components/Table/ResourceTable";
import RowActions from "../../components/Table/RowActions";
import { ColumnFormat } from "../../config/ColumnConfig";
import { GotItVoucher, VoucherStatus } from "../../config/FinanceConfig";
import { useToast } from "../../contexts/ToastContext";
import useDialog from "../../hook/useDialog";
import { useGotItVouchers } from "../../hook/useGotItVouchers";
import { formatDate, formatDateTime, formatMoney, formatNumber } from "../../utils/format";

const STATUSES: VoucherStatus[] = ["success", "cancelled"];
// What the API takes in one call.
const MAX_CODES = 500;

interface LookupResult {
    selected: number;
    cancelled: number;
    missing: string[];
}

const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));
const sumOf = (vouchers: GotItVoucher[]) => vouchers.reduce((sum, voucher) => sum + voucher.amount, 0);

interface GotItVouchersProps {
    // The balance changes with every cancelled voucher.
    onBalanceChange: () => void;
}

const GotItVouchers: React.FC<GotItVouchersProps> = ({ onBalanceChange }) => {
    const { t } = useTranslation();
    const { showToast } = useToast();
    const { openDialog, dialogProps } = useDialog();
    const {
        vouchers, counts, actionState, total, status, setStatus, searchTerm, setSearchTerm, page, setPage, rowsPerPage, setRowsPerPage,
        lookupVouchers, cancelVouchers, restoreVouchers,
    } = useGotItVouchers();

    // Kept across pages and searches, so a list can be put together before it is cancelled.
    const [ selected, setSelected ] = useState<Record<number, GotItVoucher>>({});
    const selectedRows = Object.values(selected);
    const selectedOnPage = vouchers.filter((voucher) => selected[voucher.id]).length;

    const [ cancelling, setCancelling ] = useState<GotItVoucher[]>([]);
    const [ cancelOpen, setCancelOpen ] = useState(false);
    const [ cancelledOn, setCancelledOn ] = useState<Dayjs | null>(null);
    const [ note, setNote ] = useState("");
    const [ saving, setSaving ] = useState(false);
    const [ formError, setFormError ] = useState<string | null>(null);

    const [ pasteOpen, setPasteOpen ] = useState(false);
    const [ pasted, setPasted ] = useState("");
    const [ lookupResult, setLookupResult ] = useState<LookupResult | null>(null);

    const codes = [...new Set(pasted.split(/[\s,;]+/).filter(Boolean))];

    const showStatus = (value: string) => {
        setStatus(STATUSES.find((item) => item === value) ?? "success");
        setPage(0);
    };

    const toggle = (rows: GotItVoucher[], on: boolean) => setSelected((current) => {
        const next = { ...current };
        rows.forEach((row) => {
            if (on) next[row.id] = row;
            else delete next[row.id];
        });
        return next;
    });

    const openCancel = (rows: GotItVoucher[]) => {
        setCancelling(rows);
        setCancelledOn(dayjs());
        setNote("");
        setFormError(null);
        setCancelOpen(true);
    };

    const restore = async (ids: number[]) => {
        try {
            const { changed } = await restoreVouchers(ids);
            onBalanceChange();
            showToast(t("finance.vouchers.restored", { count: changed.length, n: formatNumber(changed.length) }));
        } catch (error) {
            showToast(errorText(error), "error");
        }
    };

    const handleCancel = async () => {
        if (!cancelledOn) return;
        setSaving(true);
        setFormError(null);
        try {
            const { changed, skipped } = await cancelVouchers(cancelling.map((voucher) => voucher.id), cancelledOn.format("YYYY-MM-DD"), note);
            setCancelOpen(false);
            setSelected({});
            setLookupResult(null);
            onBalanceChange();
            if (changed.length === 0) {
                showToast(t("finance.vouchers.nothingChanged"), "warning");
                return;
            }
            const done = t("finance.vouchers.cancelled", { count: changed.length, n: formatNumber(changed.length) });
            showToast(skipped > 0 ? `${done} ${t("finance.vouchers.skipped", { count: skipped, n: formatNumber(skipped) })}` : done, "success", {
                label: t("finance.deposit.undo"),
                onClick: () => restore(changed),
            });
        } catch (error) {
            setFormError(errorText(error));
        } finally {
            setSaving(false);
        }
    };

    const handleLookup = async () => {
        setSaving(true);
        setFormError(null);
        try {
            const { found, missing } = await lookupVouchers(codes);
            const active = found.filter((voucher) => voucher.status === "success");
            toggle(active, true);
            setLookupResult({ selected: active.length, cancelled: found.length - active.length, missing });
            showStatus("success");
            setPasteOpen(false);
        } catch (error) {
            setFormError(errorText(error));
        } finally {
            setSaving(false);
        }
    };

    const confirmRestore = (voucher: GotItVoucher) => openDialog({
        title: t("finance.vouchers.restore.title"),
        message: t("finance.vouchers.restore.message", { code: voucher.transaction_id, amount: formatMoney(voucher.amount) }),
        confirmText: t("finance.vouchers.restore.confirm"),
        showConfirmButton: true,
        onConfirm: () => restore([voucher.id]),
    });

    const showCancelled = status === "cancelled";

    const columns: ColumnFormat[] = [
        ...(showCancelled ? [] : [{
            label: "",
            name: "select",
            type: "boolean",
            align: "center",
            width: 48,
            renderHeader: () => (
                <Checkbox
                    size="small"
                    checked={vouchers.length > 0 && selectedOnPage === vouchers.length}
                    indeterminate={selectedOnPage > 0 && selectedOnPage < vouchers.length}
                    disabled={vouchers.length === 0}
                    onChange={() => toggle(vouchers, selectedOnPage < vouchers.length)}
                    slotProps={{ input: { "aria-label": t("finance.vouchers.selectPage") } }}
                />
            ),
            renderCell: (row: GotItVoucher) => (
                <Checkbox
                    size="small"
                    checked={Boolean(selected[row.id])}
                    onChange={() => toggle([row], !selected[row.id])}
                    slotProps={{ input: { "aria-label": t("finance.vouchers.selectRow", { code: row.transaction_id }) } }}
                />
            ),
        } as ColumnFormat]),
        {
            label: t("finance.vouchers.columns.voucher"),
            name: "transaction_id",
            type: "string",
            flex: 1.8,
            renderCell: (row: GotItVoucher) => (
                <CellStack primary={row.transaction_id} secondary={row.serial ? t("finance.vouchers.serial", { serial: row.serial }) : undefined} title={row.transaction_id} numeric />
            ),
        },
        {
            label: t("finance.vouchers.columns.project"),
            name: "project_name",
            type: "string",
            flex: 1.5,
            renderCell: (row: GotItVoucher) => <CellStack primary={row.project_name ?? "—"} secondary={row.project_code ?? undefined} title={row.project_name ?? undefined} />,
        },
        {
            label: t("finance.vouchers.columns.respondent"),
            name: "respondent_id",
            type: "string",
            flex: 1.2,
            renderCell: (row: GotItVoucher) => <CellStack primary={row.respondent_id ?? "—"} secondary={row.phone_number || undefined} numeric />,
        },
        {
            label: t("finance.vouchers.columns.sent"),
            name: "created_at",
            type: "string",
            width: 150,
            renderCell: (row: GotItVoucher) => formatDateTime(row.created_at),
        },
        {
            label: t("finance.vouchers.columns.amount"),
            name: "amount",
            type: "number",
            align: "right",
            width: 120,
            renderCell: (row: GotItVoucher) => <Box component="span" sx={{ fontVariantNumeric: "tabular-nums" }}>{formatMoney(row.amount)}</Box>,
        },
        ...(showCancelled ? [{
            label: t("finance.vouchers.columns.cancelled"),
            name: "cancelled_on",
            type: "string",
            flex: 1.5,
            // Those marked in the database before this page existed only have their status text.
            renderCell: (row: GotItVoucher) => row.cancelled_on ? (
                <CellStack
                    primary={formatDate(row.cancelled_on)}
                    secondary={[row.cancelled_by, row.cancel_note].filter(Boolean).join(" · ") || undefined}
                    title={row.cancel_note ?? undefined}
                />
            ) : <Typography variant="body2" sx={{ color: "text.secondary", whiteSpace: "normal" }}>{row.status_text}</Typography>,
        } as ColumnFormat] : []),
        {
            label: "",
            name: "actions",
            type: "menu",
            align: "right",
            width: 56,
            renderAction: (row: GotItVoucher) => (
                <RowActions
                    menuLabel={t("finance.vouchers.actionsFor", { code: row.transaction_id })}
                    items={[
                        { label: t("finance.vouchers.markCancelled"), icon: BlockOutlined, tone: "danger", onClick: () => openCancel([row]), hidden: showCancelled },
                        { label: t("finance.vouchers.restore.menu"), icon: Undo, onClick: () => confirmRestore(row), hidden: !showCancelled },
                    ]}
                />
            ),
        },
    ];

    return (
        <>
            <ResourceTable
                columns={columns}
                data={vouchers}
                actionStatus={actionState}
                page={page}
                rowsPerPage={rowsPerPage}
                total={total}
                onPageChange={(_event, next) => setPage(next)}
                onRowsPerPageChange={(event) => {
                    setRowsPerPage(parseInt(event.target.value, 10));
                    setPage(0);
                }}
                tabs={STATUSES.map((value) => ({ value, label: t(`finance.vouchers.status.${value}`), count: counts?.[value] }))}
                tab={status}
                onTabChange={showStatus}
                search={{
                    placeholder: t("finance.vouchers.search"),
                    defaultValue: searchTerm,
                    onChange: (value) => {
                        setSearchTerm(value);
                        setPage(0);
                    },
                }}
                toolbarActions={
                    <Button
                        size="small"
                        variant="outlined"
                        color="inherit"
                        startIcon={<ContentPasteSearchOutlined />}
                        onClick={() => {
                            setPasted("");
                            setFormError(null);
                            setPasteOpen(true);
                        }}
                    >
                        {t("finance.vouchers.paste.button")}
                    </Button>
                }
                bulkBar={!showCancelled && selectedRows.length > 0 ? (
                    <BulkActionBar
                        label={t("finance.vouchers.selected", { count: selectedRows.length, n: formatNumber(selectedRows.length) })}
                        summary={t("gifts.bulk.total", { amount: formatMoney(sumOf(selectedRows)) })}
                        onClear={() => setSelected({})}
                        actions={
                            <Button size="small" variant="contained" color="error" startIcon={<BlockOutlined />} disabled={selectedRows.length > MAX_CODES} onClick={() => openCancel(selectedRows)}>
                                {t("finance.vouchers.markCancelled")}
                            </Button>
                        }
                    />
                ) : null}
                banner={lookupResult && (
                    <Alert severity={lookupResult.missing.length > 0 ? "warning" : "info"} onClose={() => setLookupResult(null)}>
                        {t("finance.vouchers.paste.found", { count: lookupResult.selected, n: formatNumber(lookupResult.selected) })}
                        {lookupResult.cancelled > 0 && ` ${t("finance.vouchers.paste.alreadyCancelled", { count: lookupResult.cancelled, n: formatNumber(lookupResult.cancelled) })}`}
                        {lookupResult.missing.length > 0 && (
                            <Box sx={{ mt: 0.5, overflowWrap: "anywhere" }}>
                                {t("finance.vouchers.paste.missing", { count: lookupResult.missing.length, n: formatNumber(lookupResult.missing.length), codes: lookupResult.missing.join(", ") })}
                            </Box>
                        )}
                    </Alert>
                )}
                emptyState={<EmptyState title={t(searchTerm ? "finance.vouchers.notFound" : showCancelled ? "finance.vouchers.noneCancelled" : "finance.vouchers.none")} />}
            />

            <FormDialog
                open={cancelOpen}
                title={t("finance.vouchers.cancelDialog.title")}
                description={t("finance.vouchers.cancelDialog.description", { count: cancelling.length, n: formatNumber(cancelling.length), amount: formatMoney(sumOf(cancelling)) })}
                error={formError}
                tone="danger"
                submitText={t("finance.vouchers.markCancelled")}
                submitDisabled={!cancelledOn?.isValid() || cancelledOn.isAfter(dayjs(), "day")}
                loading={saving}
                maxWidth="xs"
                onClose={() => setCancelOpen(false)}
                onSubmit={handleCancel}
            >
                <Box sx={{ display: "flex", flexDirection: "column", gap: 2 }}>
                    <DatePicker
                        label={t("finance.vouchers.cancelDialog.date")}
                        value={cancelledOn}
                        maxDate={dayjs()}
                        onChange={(value) => setCancelledOn(value ? dayjs(value) : null)}
                        slotProps={{ textField: { size: "small", fullWidth: true } }}
                    />
                    <TextField
                        size="small"
                        fullWidth
                        label={t("finance.vouchers.cancelDialog.note")}
                        value={note}
                        onChange={(event) => setNote(event.target.value)}
                        slotProps={{ htmlInput: { maxLength: 255 } }}
                    />
                </Box>
            </FormDialog>

            <FormDialog
                open={pasteOpen}
                title={t("finance.vouchers.paste.title")}
                description={t("finance.vouchers.paste.description")}
                error={formError ?? (codes.length > MAX_CODES ? t("finance.vouchers.paste.tooMany", { max: MAX_CODES }) : null)}
                submitText={t("finance.vouchers.paste.submit", { count: codes.length, n: formatNumber(codes.length) })}
                submitDisabled={codes.length === 0 || codes.length > MAX_CODES}
                loading={saving}
                onClose={() => setPasteOpen(false)}
                onSubmit={handleLookup}
            >
                <TextField
                    autoFocus
                    multiline
                    minRows={6}
                    maxRows={12}
                    fullWidth
                    label={t("finance.vouchers.paste.codes")}
                    value={pasted}
                    onChange={(event) => setPasted(event.target.value)}
                />
            </FormDialog>

            <ConfirmDialog {...dialogProps} />
        </>
    );
};

export default GotItVouchers;
