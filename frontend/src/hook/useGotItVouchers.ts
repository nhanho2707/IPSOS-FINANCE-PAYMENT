import { useCallback, useEffect, useState } from "react";
import axios from "axios";
import { ApiConfig } from "../config/ApiConfig";
import { DEFAULT_ROWS_PER_PAGE } from "../config/ColumnConfig";
import { GotItVoucher, VoucherChange, VoucherStatus } from "../config/FinanceConfig";
import { ActionState } from "../components/Table/ReusableTable";
import i18n from "../i18n/i18n";

const config = () => ({ headers: { "Authorization": `Bearer ${localStorage.getItem("authToken")}` } });

const errorMessage = (error: unknown, fallback: string): string =>
    (axios.isAxiosError(error) && error.response?.data?.message) || fallback;

// The changes throw an Error with the message to show.
export function useGotItVouchers() {
    const [ vouchers, setVouchers ] = useState<GotItVoucher[]>([]);
    const [ counts, setCounts ] = useState<Record<VoucherStatus, number> | null>(null);
    const [ actionState, setActionState ] = useState<ActionState>({ type: "idle", loading: false, error: false, message: "" });

    const [ status, setStatus ] = useState<VoucherStatus>("success");
    const [ searchTerm, setSearchTerm ] = useState("");
    const [ page, setPage ] = useState(0);
    const [ rowsPerPage, setRowsPerPage ] = useState(DEFAULT_ROWS_PER_PAGE);
    const [ total, setTotal ] = useState(0);

    const fetchVouchers = useCallback(async () => {
        setActionState({ type: "fetch", loading: true, error: false, message: "" });
        try {
            const response = await axios.get(ApiConfig.gotit.vouchers, {
                ...config(),
                params: { status, search: searchTerm || undefined, page: page + 1, per_page: rowsPerPage },
            });
            setVouchers(response.data.data);
            setTotal(response.data.meta.total);
            setCounts(response.data.meta.counts);
            setActionState({ type: "fetch", loading: false, error: false, message: "" });
        } catch (error) {
            setActionState({ type: "fetch", loading: false, error: true, message: errorMessage(error, i18n.t("finance.vouchers.loadFailed")) });
        }
    }, [status, searchTerm, page, rowsPerPage]);

    const lookupVouchers = useCallback(async (codes: string[]): Promise<{ found: GotItVoucher[]; missing: string[] }> => {
        try {
            const response = await axios.post(ApiConfig.gotit.lookupVouchers, { codes }, config());
            return { found: response.data.data, missing: response.data.missing };
        } catch (error) {
            throw new Error(errorMessage(error, i18n.t("finance.vouchers.loadFailed")));
        }
    }, []);

    const change = useCallback(async (url: string, data: object): Promise<VoucherChange> => {
        try {
            const response = await axios.post<{ data: VoucherChange }>(url, data, config());
            await fetchVouchers();
            return response.data.data;
        } catch (error) {
            throw new Error(errorMessage(error, i18n.t("finance.vouchers.saveFailed")));
        }
    }, [fetchVouchers]);

    const cancelVouchers = useCallback((ids: number[], cancelledOn: string, note: string) =>
        change(ApiConfig.gotit.cancelVouchers, { ids, cancelled_on: cancelledOn, note: note.trim() || null }), [change]);

    const restoreVouchers = useCallback((ids: number[]) => change(ApiConfig.gotit.restoreVouchers, { ids }), [change]);

    useEffect(() => {
        fetchVouchers();
    }, [fetchVouchers]);

    return {
        vouchers, counts, actionState, total, status, setStatus, searchTerm, setSearchTerm, page, setPage, rowsPerPage, setRowsPerPage,
        lookupVouchers, cancelVouchers, restoreVouchers,
    };
}
