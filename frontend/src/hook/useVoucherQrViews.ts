import { useCallback, useEffect, useState } from "react";
import axios from "axios";
import { ApiConfig } from "../config/ApiConfig";
import { EarlierQrViews, VoucherQr, VoucherQrAnswer, VoucherQrLimit, VoucherQrLogEntry } from "../config/VoucherQrConfig";
import { ActionState } from "../components/Table/ReusableTable";
import i18n from "../i18n/i18n";

const config = () => ({ headers: { "Authorization": `Bearer ${localStorage.getItem("authToken")}` } });

// Every opening is recorded by the server, so this is only called when somebody asks for the code. Throws an Error
// with the message to show when it failed for another reason than the ones in VoucherQrAnswer.
export const openVoucherQr = async (projectId: number, respondentId: number, reason?: string): Promise<VoucherQrAnswer> => {
    const url = ApiConfig.project.voucherQr.replace("{projectId}", projectId.toString()).replace("{projectRespondentId}", respondentId.toString());

    try {
        const response = await axios.post<{ data: VoucherQr }>(url, { reason }, config());
        return { state: "shown", voucher: response.data.data };
    } catch (error) {
        const answer = axios.isAxiosError<{ message?: string; data?: { earlier?: EarlierQrViews } & Partial<VoucherQrLimit> }>(error) ? error.response : undefined;
        const { earlier, count, minutes = null, retry_at } = answer?.data?.data ?? {};

        if (answer?.status === 422 && earlier) return { state: "reason", earlier };
        if (answer?.status === 429 && count !== undefined && retry_at) return { state: "blocked", limit: { count, minutes, retry_at } };
        throw new Error(answer?.data?.message || i18n.t("gifts.qr.loadFailed"));
    }
};

// Who opened which voucher, of one project or of one person. Loads only while the history is open.
export function useVoucherQrViews(open: boolean, projectId?: number, userId?: number) {
    const [ views, setViews ] = useState<VoucherQrLogEntry[]>([]);
    const [ actionState, setActionState ] = useState<ActionState>({ type: "idle", loading: false, error: false, message: "" });
    const [ page, setPage ] = useState(0);
    const [ rowsPerPage, setRowsPerPage ] = useState(100);
    const [ total, setTotal ] = useState(0);

    const fetchViews = useCallback(async () => {
        if (!open) return;

        setActionState({ type: "fetch", loading: true, error: false, message: "" });
        try {
            const response = await axios.get(ApiConfig.project.voucherQrViews, {
                ...config(),
                params: { project_id: projectId, user_id: userId, page: page + 1, per_page: rowsPerPage },
            });
            setViews(response.data.data);
            setTotal(response.data.meta.total);
            setActionState({ type: "fetch", loading: false, error: false, message: "" });
        } catch {
            setActionState({ type: "fetch", loading: false, error: true, message: i18n.t("gifts.qrHistory.loadFailed") });
        }
    }, [open, projectId, userId, page, rowsPerPage]);

    useEffect(() => {
        if (!open) return;
        setViews([]);
        setPage(0);
    }, [open, projectId, userId]);

    useEffect(() => {
        fetchViews();
    }, [fetchViews]);

    return { views, actionState, total, page, setPage, rowsPerPage, setRowsPerPage };
}
