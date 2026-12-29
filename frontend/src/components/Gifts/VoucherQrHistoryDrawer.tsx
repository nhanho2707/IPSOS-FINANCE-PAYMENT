import React from "react";
import { Button } from "@mui/material";
import { ContentCopyOutlined } from "@mui/icons-material";
import { useTranslation } from "react-i18next";
import { ColumnFormat } from "../../config/ColumnConfig";
import { VoucherQrLogEntry } from "../../config/VoucherQrConfig";
import { useToast } from "../../contexts/ToastContext";
import { useVoucherQrViews } from "../../hook/useVoucherQrViews";
import { copyText } from "../../utils/clipboard";
import { formatDateTime, formatMoney, formatNumber } from "../../utils/format";
import DetailDrawer from "../DetailDrawer";
import StatusChip from "../StatusChip";
import CellStack from "../Table/CellStack";
import ReusableTable from "../Table/ReusableTable";

interface VoucherQrHistoryDrawerProps {
    open: boolean;
    projectId?: number;
    // Set for the openings of one person, in all projects.
    userId?: number;
    onClose: () => void;
}

const VoucherQrHistoryDrawer: React.FC<VoucherQrHistoryDrawerProps> = ({ open, projectId, userId, onClose }) => {
    const { t } = useTranslation();
    const { showToast } = useToast();
    const { views, actionState, total, page, setPage, rowsPerPage, setRowsPerPage } = useVoucherQrViews(open, projectId, userId);

    // For the request to GotIt and for "Find by list" on the GotIt vouchers tab, one per line.
    const orderCodes = [...new Set(views.filter((view) => view.result === "shown").map((view) => view.order_code))];

    const copyCodes = () => copyText(orderCodes.join("\n"))
        .then(() => showToast(t("gifts.qrHistory.copied")))
        .catch(() => showToast(t("gifts.qrHistory.copyFailed"), "error"));

    // Fixed widths: on a phone the table scrolls sideways instead of cutting every column short.
    const columns: ColumnFormat[] = [
        {
            label: t("gifts.qrHistory.columns.opened"),
            name: "opened_at",
            type: "string",
            width: 156,
            renderCell: (row: VoucherQrLogEntry) => <CellStack primary={formatDateTime(row.opened_at)} secondary={row.ip_address ?? undefined} numeric />,
        },
        {
            label: t("gifts.qrHistory.columns.person"),
            name: "opened_by",
            type: "string",
            width: 190,
            renderCell: (row: VoucherQrLogEntry) => <CellStack primary={row.opened_by ?? "—"} secondary={row.reason && `“${row.reason}”`} title={row.reason ?? undefined} />,
        },
        {
            label: t("gifts.qrHistory.columns.respondent"),
            name: "respondent_id",
            type: "string",
            width: 140,
            renderCell: (row: VoucherQrLogEntry) => <CellStack primary={row.respondent_id ?? "—"} secondary={row.project_code ?? undefined} title={row.project_name ?? undefined} />,
        },
        {
            label: t("gifts.qrHistory.columns.voucher"),
            name: "order_code",
            type: "string",
            width: 250,
            renderCell: (row: VoucherQrLogEntry) => <CellStack primary={row.order_code} secondary={formatMoney(row.amount)} title={row.order_code} numeric />,
        },
        {
            label: t("gifts.qrHistory.columns.result"),
            name: "result",
            type: "string",
            width: 124,
            renderCell: (row: VoucherQrLogEntry) => <StatusChip label={t(`gifts.qrHistory.result.${row.result}`)} tone={row.result === "blocked" ? "danger" : "neutral"} />,
        },
    ];

    return (
        <DetailDrawer
            open={open}
            onClose={onClose}
            title={t("gifts.qrHistory.title")}
            subtitle={userId === undefined ? t("gifts.qrHistory.ofProject") : t("gifts.qrHistory.ofPerson", { name: views[0]?.opened_by ?? "…" })}
            width={920}
            footer={
                <Button variant="outlined" color="inherit" startIcon={<ContentCopyOutlined />} disabled={orderCodes.length === 0} onClick={copyCodes}>
                    {t("gifts.qrHistory.copyCodes", { count: orderCodes.length, n: formatNumber(orderCodes.length) })}
                </Button>
            }
        >
            <ReusableTable
                columns={columns}
                data={views}
                actionStatus={actionState}
                page={page}
                rowsPerPage={rowsPerPage}
                total={total}
                onPageChange={(_event, next) => setPage(next)}
                onRowsPerPageChange={(event) => {
                    setRowsPerPage(parseInt(event.target.value, 10));
                    setPage(0);
                }}
                emptyText={t("gifts.qrHistory.empty")}
                inset={false}
                dense
            />
        </DetailDrawer>
    );
};

export default VoucherQrHistoryDrawer;
