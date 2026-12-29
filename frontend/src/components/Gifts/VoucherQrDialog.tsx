import React, { useCallback, useEffect, useRef, useState } from "react";
import { Alert, AlertTitle, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, Link, Skeleton, TextField, Typography } from "@mui/material";
import { ContentCopyOutlined, FileDownloadOutlined } from "@mui/icons-material";
import { useTranslation } from "react-i18next";
import { useToast } from "../../contexts/ToastContext";
import { OfflineProjectRespondentData } from "../../config/OfflineProjectRespondentFieldsConfig";
import { EarlierQrViews, VoucherQrAnswer, VoucherQrLimit } from "../../config/VoucherQrConfig";
import { copyText } from "../../utils/clipboard";
import { formatDate, formatDateTime, formatMoney, formatNumber, formatPhone } from "../../utils/format";
import EmptyState from "../EmptyState";

const EarlierOpenings: React.FC<{ earlier: EarlierQrViews }> = ({ earlier: { count, latest } }) => {
    const { t } = useTranslation();
    if (count === 0) return null;

    return (
        <Box sx={{ mt: 2, textAlign: "left" }}>
            <Typography variant="body2" sx={{ fontWeight: 600, mb: 0.5 }}>{t("gifts.qr.earlier", { count, n: formatNumber(count) })}</Typography>
            <Box component="ul" sx={{ listStyle: "none", m: 0, p: 0 }}>
                {latest.map((view) => (
                    <Box component="li" key={view.id} sx={{ py: 0.75, borderTop: 1, borderColor: "divider", overflowWrap: "anywhere" }}>
                        <Typography variant="body2">{view.opened_by ?? "—"} · {formatDateTime(view.opened_at)}</Typography>
                        <Typography variant="caption" component="p" sx={{ color: "text.secondary" }}>
                            {[view.reason && `“${view.reason}”`, view.ip_address].filter(Boolean).join(" · ")}
                        </Typography>
                    </Box>
                ))}
            </Box>
        </Box>
    );
};

const LimitReached: React.FC<{ limit: VoucherQrLimit }> = ({ limit: { count, minutes, retry_at } }) => {
    const { t } = useTranslation();
    const values = { count, n: formatNumber(count), time: formatDateTime(retry_at) };

    return (
        <Alert severity="warning" sx={{ textAlign: "left" }}>
            <AlertTitle>{t("gifts.qr.limitTitle")}</AlertTitle>
            {minutes ? t("gifts.qr.limitMinutes", { ...values, minutes }) : t("gifts.qr.limitDay", values)} {t("gifts.qr.limitTold")}
        </Alert>
    );
};

interface VoucherQrDialogProps {
    respondent: OfflineProjectRespondentData | null;
    openVoucher: (respondentId: number, reason?: string) => Promise<VoucherQrAnswer>;
    onClose: () => void;
}

// The voucher is asked for when the dialog opens and forgotten when it closes: whoever has the link has the money.
const VoucherQrDialog: React.FC<VoucherQrDialogProps> = ({ respondent, openVoucher, onClose }) => {
    const { t } = useTranslation();
    const { showToast } = useToast();
    const [ answer, setAnswer ] = useState<VoucherQrAnswer | null>(null);
    const [ error, setError ] = useState<string | null>(null);
    const [ reason, setReason ] = useState("");
    const [ loading, setLoading ] = useState(false);
    const respondentId = respondent?.id;
    const openFor = useRef<number | undefined>(undefined);

    const load = useCallback(async (id: number, why?: string) => {
        // The dialog may be open for another respondent when the answer arrives; that one must not get this voucher.
        const ifStillOpen = (update: () => void) => { if (openFor.current === id) update(); };

        setLoading(true);
        setError(null);
        try {
            const result = await openVoucher(id, why);
            ifStillOpen(() => setAnswer(result));
        } catch (failure) {
            ifStillOpen(() => setError(failure instanceof Error ? failure.message : String(failure)));
        } finally {
            ifStillOpen(() => setLoading(false));
        }
    }, [openVoucher]);

    useEffect(() => {
        openFor.current = respondentId;
        setAnswer(null);
        setError(null);
        setReason("");
        setLoading(false);
        if (respondentId !== undefined) load(respondentId);
    }, [respondentId, load]);

    const voucher = answer?.state === "shown" ? answer.voucher : null;
    const askReason = answer?.state === "reason";

    const submitReason = (event: React.FormEvent) => {
        event.preventDefault();
        if (respondentId !== undefined && reason.trim()) load(respondentId, reason.trim());
    };

    const copyLink = () => copyText(voucher?.voucher_link ?? "")
        .then(() => showToast(t("gifts.qr.copied")))
        .catch(() => showToast(t("gifts.qr.copyFailed"), "error"));

    return (
        <Dialog open={respondent !== null} onClose={onClose} fullWidth maxWidth="xs" aria-labelledby="voucher-qr-title">
            <DialogTitle id="voucher-qr-title">{t("gifts.qr.title")}</DialogTitle>
            <DialogContent sx={{ textAlign: "center" }}>
                <Typography variant="body2" sx={{ color: "text.secondary", mb: 2 }}>
                    {respondent && `${respondent.respondent_id} · ${formatPhone(respondent.phone_number)}`}
                </Typography>
                {error && !askReason ? (
                    <EmptyState dense title={error} />
                ) : answer?.state === "reason" ? (
                    <Box component="form" id="voucher-qr-reason" onSubmit={submitReason} sx={{ textAlign: "left" }}>
                        {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
                        <Typography variant="body2" sx={{ mb: 2 }}>{t("gifts.qr.reasonNeeded")}</Typography>
                        <TextField
                            autoFocus
                            fullWidth
                            size="small"
                            label={t("gifts.qr.reason")}
                            placeholder={t("gifts.qr.reasonExample")}
                            value={reason}
                            onChange={(event) => setReason(event.target.value)}
                            slotProps={{ htmlInput: { maxLength: 255 } }}
                        />
                        <EarlierOpenings earlier={answer.earlier} />
                    </Box>
                ) : answer?.state === "blocked" ? (
                    <LimitReached limit={answer.limit} />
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
                        <EarlierOpenings earlier={voucher.earlier} />
                    </>
                ) : (
                    <Skeleton variant="rounded" width={240} height={240} sx={{ mx: "auto" }} />
                )}
            </DialogContent>
            <DialogActions sx={{ px: 3, pb: 2, flexWrap: "wrap", gap: 1 }}>
                <Button color="inherit" onClick={onClose}>{t("common.actions.close")}</Button>
                {askReason && (
                    <Button type="submit" form="voucher-qr-reason" variant="contained" loading={loading} disabled={!reason.trim()}>{t("gifts.qr.showCode")}</Button>
                )}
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
