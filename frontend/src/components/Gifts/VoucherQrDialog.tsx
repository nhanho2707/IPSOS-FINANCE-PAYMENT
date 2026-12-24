import React, { useEffect, useState } from "react";
import { Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, Link, Skeleton, Typography } from "@mui/material";
import { ContentCopyOutlined, FileDownloadOutlined } from "@mui/icons-material";
import { useTranslation } from "react-i18next";
import { useToast } from "../../contexts/ToastContext";
import { OfflineProjectRespondentData, VoucherQr } from "../../config/OfflineProjectRespondentFieldsConfig";
import { formatDate, formatMoney, formatPhone } from "../../utils/format";
import EmptyState from "../EmptyState";

interface VoucherQrDialogProps {
    respondent: OfflineProjectRespondentData | null;
    loadVoucher: (respondentId: number) => Promise<VoucherQr>;
    onClose: () => void;
}

// The voucher is loaded when the dialog opens and forgotten when it closes: whoever has the link has the money.
const VoucherQrDialog: React.FC<VoucherQrDialogProps> = ({ respondent, loadVoucher, onClose }) => {
    const { t } = useTranslation();
    const { showToast } = useToast();
    const [ voucher, setVoucher ] = useState<VoucherQr | null>(null);
    const [ error, setError ] = useState<string | null>(null);
    const respondentId = respondent?.id;

    useEffect(() => {
        setVoucher(null);
        setError(null);
        if (respondentId === undefined) return;

        let current = true;
        loadVoucher(respondentId)
            .then((loaded) => current && setVoucher(loaded))
            .catch((reason) => current && setError(reason instanceof Error ? reason.message : String(reason)));
        return () => { current = false; };
    }, [respondentId, loadVoucher]);

    const copyLink = () => navigator.clipboard.writeText(voucher?.voucher_link ?? "")
        .then(() => showToast(t("gifts.qr.copied")))
        .catch(() => showToast(t("gifts.qr.copyFailed"), "error"));

    return (
        <Dialog open={respondent !== null} onClose={onClose} fullWidth maxWidth="xs" aria-labelledby="voucher-qr-title">
            <DialogTitle id="voucher-qr-title">{t("gifts.qr.title")}</DialogTitle>
            <DialogContent sx={{ textAlign: "center" }}>
                <Typography variant="body2" sx={{ color: "text.secondary", mb: 2 }}>
                    {respondent && `${respondent.respondent_id} · ${formatPhone(respondent.phone_number)}`}
                </Typography>
                {error ? (
                    <EmptyState dense title={error} />
                ) : voucher ? (
                    <>
                        <Box component="img" src={voucher.qr_code} alt={t("gifts.qr.alt")} sx={{ width: 240, height: 240, maxWidth: "100%" }} />
                        <Typography variant="h2" component="p" sx={{ mt: 1 }}>{formatMoney(voucher.amount)}</Typography>
                        {voucher.expired_date && (
                            <Typography variant="body2" sx={{ color: "text.secondary" }}>{t("gifts.qr.expires", { date: formatDate(voucher.expired_date) })}</Typography>
                        )}
                        <Link href={voucher.voucher_link} target="_blank" rel="noopener noreferrer" variant="body2" sx={{ display: "block", mt: 1, overflowWrap: "anywhere" }}>
                            {voucher.voucher_link}
                        </Link>
                        <Typography variant="caption" component="p" sx={{ color: "text.secondary", mt: 1.5 }}>{t("gifts.qr.note")}</Typography>
                    </>
                ) : (
                    <Skeleton variant="rounded" width={240} height={240} sx={{ mx: "auto" }} />
                )}
            </DialogContent>
            <DialogActions sx={{ px: 3, pb: 2, flexWrap: "wrap", gap: 1 }}>
                <Button color="inherit" onClick={onClose}>{t("common.actions.close")}</Button>
                {voucher && (
                    <>
                        <Button variant="outlined" color="inherit" startIcon={<ContentCopyOutlined />} onClick={copyLink}>{t("gifts.qr.copy")}</Button>
                        <Button variant="contained" startIcon={<FileDownloadOutlined />} href={voucher.qr_code} download={`qr-${respondent?.respondent_id}.png`}>{t("gifts.qr.download")}</Button>
                    </>
                )}
            </DialogActions>
        </Dialog>
    );
};

export default VoucherQrDialog;
