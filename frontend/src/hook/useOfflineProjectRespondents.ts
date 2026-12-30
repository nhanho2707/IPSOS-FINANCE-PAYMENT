import { useCallback, useEffect, useState } from "react";
import { GiftForm, GiftStatus, GiftStatusCounts, OfflineGiftBulkSendResult, OfflineGiftSendResult, OfflineProjectRespondentData, OfflineProjectRespondentImportPayload, OfflineImportResult } from "../config/OfflineProjectRespondentFieldsConfig";
import { ApiConfig } from "../config/ApiConfig";
import axios from "axios";
import { getServiceCode } from "../utils/VinnetFunctions";
import i18n from "../i18n/i18n";
import { DEFAULT_ROWS_PER_PAGE } from "../config/ColumnConfig";
import { downloadExport } from "../utils/exportFile";
import { formatMoney, formatNumber } from "../utils/format";

interface ImportErrorDetail {
    // Null when a single respondent was refused.
    row: number | null,
    type: string,
    respondent_id: string
}

interface ImportErrorResponse {
    message?: string,
    error_count?: number,
    // Row checks return a list; Laravel's FormRequest validation returns field-keyed messages.
    errors?: ImportErrorDetail[] | Record<string, string[]>
}

const MAX_ERROR_ROWS_SHOWN = 20;

const formatRowList = (rows: number[]) => {
    const sorted = Array.from(new Set(rows)).sort((a, b) => a - b);
    const shown = sorted.slice(0, MAX_ERROR_ROWS_SHOWN).join(", ");
    return sorted.length > MAX_ERROR_ROWS_SHOWN ? `${shown}, …` : shown;
};

// A check added to the backend later is still shown, by its code.
const importErrorReason = (type: string): string =>
    i18n.t(`gifts.importErrors.${type}` as "gifts.importErrors.DUPLICATE", { defaultValue: type });

// Why one respondent was refused, without the row numbers that only mean something for a file.
const refusalReasons = (error: unknown): Error => {
    const data: ImportErrorResponse | undefined = axios.isAxiosError(error) ? error.response?.data : undefined;
    const errors = data?.errors;

    if (!errors) return new Error(data?.message ?? i18n.t("gifts.form.notSaved"));

    const types = Array.isArray(errors)
        ? errors.map((item) => item.type)
        : Object.keys(errors).map((key) => `${key.replace(/^project_respondents\.\d+\./, "").toUpperCase()}_INVALID`);

    return new Error([...new Set(types)].map(importErrorReason).join("\n"));
};

const formatImportErrors = (data: ImportErrorResponse | undefined): string => {
    const errors = data?.errors;

    if (!errors) {
        return data?.message ?? i18n.t("gifts.errors.importFailed");
    }

    const grouped: Record<string, number[]> = {};

    if (Array.isArray(errors)) {
        errors.forEach(e => {
            (grouped[e.type] ??= []).push(e.row ?? 0);
        });
    } else {
        Object.entries(errors).forEach(([key, messages]) => {
            const match = key.match(/^project_respondents\.(\d+)\.(\w+)$/);

            if (!match) {
                grouped[messages[0] ?? key] ??= [];
                return;
            }

            // Payload index 0 is spreadsheet row 2 (row 1 is the header).
            const label = `${match[2].toUpperCase()}_INVALID`;
            (grouped[label] ??= []).push(Number(match[1]) + 2);
        });
    }

    const invalidRows = new Set(Object.values(grouped).flat()).size;

    const lines = Object.entries(grouped).map(([type, rows]) => {
        const reason = importErrorReason(type);
        return rows.length ? i18n.t("gifts.importErrors.line", { reason, rows: formatRowList(rows) }) : reason;
    });

    return [i18n.t("gifts.importErrors.title", { count: invalidRows, n: formatNumber(invalidRows) }), "", ...lines].join("\n");
};

// 900: gift sent, 996: test environment (marked as received without calling the provider).
const GIFT_SUCCESS_STATUS_CODES = [900, 996];

const PENDING_FETCH_PAGE_SIZE = 200;

// Failing respondents are moved out of "pending" and cannot be resent from the page, so a
// systemic failure (e.g. provider balance exhausted) must stop the run instead of burning the list.
export const MAX_CONSECUTIVE_GIFT_FAILURES = 5;

export function useOfflineProjectRespondents(projectId: number) {
    
    const [ offineProjectRespondents, setOfflineProjectRespondents ] = useState<OfflineProjectRespondentData[]>([]);
    const [ loading, setLoading ] = useState(false);
    const [ error, setError ] = useState(false);
    const [ message, setMessage ] = useState("");

    const [ page, setPage ] = useState(0);
    const [ rowsPerPage, setRowsPerPage ] = useState(DEFAULT_ROWS_PER_PAGE);
    const [ searchTerm, setSearchTerm ] = useState("");
    const [ statusFilter, setStatusFilter ] = useState<GiftStatus | "all">("all");
    const [ statusCounts, setStatusCounts ] = useState<GiftStatusCounts | null>(null);

    // Whether the backend lets staff open and send voucher QR codes (VOUCHER_QR_ENABLED).
    const [ qrEnabled, setQrEnabled ] = useState(false);

    const [ meta, setMeta ] = useState<any>(null);
    const [ total, setTotal ] = useState(0);

    const fetchProjectRespondents = useCallback(async(page = 0, rowsPerPage = 0, searchTerm = "") => {
        try
        {
            setLoading(true);
            setError(false);
            setMessage("");

            const token = localStorage.getItem('authToken');
            
            const url = `${ApiConfig.project.viewOfflineProjectRespondents.replace("{projectId}", projectId.toString())}`;

            const response = await axios.get(url, {
                method: 'GET',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${token}`
                },
                params: {
                    page: page + 1,
                    perPage: rowsPerPage,
                    searchTerm: searchTerm,
                    ...(statusFilter !== "all" && { status: statusFilter })
                }
            });

            setOfflineProjectRespondents(response.data.data);
            setMeta(response.data.meta);
            setTotal(response.data.meta.total);
            setStatusCounts(response.data.meta.status_counts ?? null);
            setQrEnabled(response.data.meta.qr_enabled === true);

        }catch(error: any){
            setError(true);
            setMessage(error.message || i18n.t('gifts.errors.load'));
        }finally{
            setLoading(false);
        }
    }, [projectId, page, rowsPerPage, searchTerm, statusFilter]);

    const importOfflineProjectRespondents = useCallback(async(payload: OfflineProjectRespondentImportPayload[]): Promise<OfflineImportResult> => {
        try
        {
            setLoading(true);
            setError(false);
            setMessage("");

            const token = localStorage.getItem('authToken');

            const url = `${ApiConfig.project.addOfflineProjectRespondents.replace("{projectId}", projectId.toString())}`;

            const response = await axios.post(url, {
                project_respondents: payload
            }, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${token}`
                },
            });

            await fetchProjectRespondents(page, rowsPerPage, searchTerm);

            const result: OfflineImportResult = {
                imported: response.data.imported_count ?? payload.length,
                live: response.data.live_count ?? response.data.imported_count ?? payload.length,
                test: response.data.test_count ?? 0,
                totalAmount: response.data.total_amount ?? 0,
                projectStatus: response.data.project_status ?? null,
            };

            // With test respondents the page shows a warning that explains them instead of this message.
            if (result.test === 0) {
                setMessage(i18n.t("gifts.importResult.done", { count: result.imported, n: formatNumber(result.imported), amount: formatMoney(result.totalAmount) }));
            }

            return result;

        } catch(error: any){
            setError(true);

            if (axios.isAxiosError(error)) {
                setMessage(error.response?.status === 422
                    ? formatImportErrors(error.response.data)
                    : (error.response?.data?.message ?? error.message));
            } else {
                setMessage(error.message);
            }

            throw error;
        } finally {
            setLoading(false);
        }
    }, [fetchProjectRespondents, page, rowsPerPage, searchTerm]);

    const removeProjectRespondent = useCallback(async (project_id: number, data: OfflineProjectRespondentData) => {
        const token = localStorage.getItem("authToken");

        const url = `${ApiConfig.project.removeProjectRespondent.replace("{projectId}", project_id.toString()).replace("{projectRespondentId}", data.id.toString())}`;

        const response = await axios.delete(url, {
            data: {
                shell_chainid: data.shell_chainid,
                respondent_id: data.respondent_id
            }, 
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${token}`
            }
        });

        await fetchProjectRespondents(page, rowsPerPage, searchTerm);

        setError(!response.data.success);
        setMessage(response.data.message);

    }, [fetchProjectRespondents, page, rowsPerPage, searchTerm]);
    
    const sendOfflineTransaction = useCallback(async (data: OfflineProjectRespondentData): Promise<OfflineGiftSendResult> => {
        const token = localStorage.getItem("authToken");

        const url = data.channel === "vinnet" ? `${ApiConfig.vinnet.performTransaction}` : `${ApiConfig.gotit.performTransaction}`;

        try
        {
            const response = await axios.post(url, {
                    token: data.token,
                    service_type: "voucher",
                    service_code: getServiceCode(data.phone_number),
                    phone_number: data.phone_number,
                    provider: data.channel,
                    delivery_method: data.delivery_method ?? "sms",
                    mode: "offline"
                }, {
                    headers: {
                        'Content-Type': 'application/json',
                        'Authorization': `Bearer ${token}`
                    }
                });

            // GotIt reports some failures with HTTP 200, so the business status code decides.
            return {
                row: data,
                success: GIFT_SUCCESS_STATUS_CODES.includes(Number(response.data.status_code)),
                message: response.data.message ?? ""
            };
        } catch(error){
            return {
                row: data,
                success: false,
                message: axios.isAxiosError(error)
                    ? (error.response?.data?.message ?? error.message)
                    : String(error)
            };
        }
    }, []);

    // The whole list as it is filtered on the page. Throws an Error with the message to show.
    const exportRespondents = useCallback((fileName: string) => downloadExport(
        ApiConfig.project.exportOfflineProjectRespondents.replace("{projectId}", projectId.toString()),
        { searchTerm: searchTerm || undefined, status: statusFilter === "all" ? undefined : statusFilter },
        fileName,
    ), [projectId, searchTerm, statusFilter]);

    // Both throw an Error with the message to show in the form.
    const addRespondent = useCallback(async ({ gift_amount, ...gift }: GiftForm) => {
        const url = ApiConfig.project.addOfflineProjectRespondents.replace("{projectId}", projectId.toString());

        try {
            await axios.post(url, { project_respondents: [{ ...gift, price_level: gift_amount }] }, { headers: { "Authorization": `Bearer ${localStorage.getItem("authToken")}` } });
        } catch (error) {
            throw refusalReasons(error);
        }
        await fetchProjectRespondents(page, rowsPerPage, searchTerm);
    }, [projectId, fetchProjectRespondents, page, rowsPerPage, searchTerm]);

    const updateRespondent = useCallback(async (respondentId: number, gift: GiftForm): Promise<OfflineProjectRespondentData> => {
        const url = ApiConfig.project.updateOfflineProjectRespondent.replace("{projectId}", projectId.toString()).replace("{projectRespondentId}", respondentId.toString());

        try {
            const response = await axios.put<{ data: OfflineProjectRespondentData }>(url, gift, { headers: { "Authorization": `Bearer ${localStorage.getItem("authToken")}` } });
            await fetchProjectRespondents(page, rowsPerPage, searchTerm);
            return response.data.data;
        } catch (error) {
            throw refusalReasons(error);
        }
    }, [projectId, fetchProjectRespondents, page, rowsPerPage, searchTerm]);

    const offlineTransactionSending = useCallback(async (project_id: number, data: OfflineProjectRespondentData) => {
        setLoading(false);
        setError(false);
        setMessage("");

        const result = await sendOfflineTransaction(data);

        await fetchProjectRespondents(page, rowsPerPage, searchTerm);

        setError(!result.success);
        setMessage(result.message);
    }, [sendOfflineTransaction, fetchProjectRespondents, page, rowsPerPage, searchTerm]);

    const fetchAllPendingProjectRespondents = useCallback(async (): Promise<OfflineProjectRespondentData[]> => {
        const token = localStorage.getItem('authToken');

        const url = `${ApiConfig.project.viewOfflineProjectRespondents.replace("{projectId}", projectId.toString())}`;

        const rows: OfflineProjectRespondentData[] = [];

        let currentPage = 1;
        let lastPage = 1;

        do {
            const response = await axios.get(url, {
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${token}`
                },
                params: {
                    page: currentPage,
                    perPage: PENDING_FETCH_PAGE_SIZE,
                    status: 'pending'
                }
            });

            rows.push(...response.data.data);
            lastPage = response.data.meta.last_page;
            currentPage++;
        } while (currentPage <= lastPage);

        return rows;
    }, [projectId]);

    // Gifts are sent one at a time: each call buys real vouchers, and the backend locks per
    // respondent, so parallel calls would only add load on the providers.
    const bulkOfflineTransactionSending = useCallback(async (
        rows: OfflineProjectRespondentData[],
        onProgress: (done: number, result: OfflineGiftSendResult) => void,
        shouldStop: () => boolean
    ): Promise<OfflineGiftBulkSendResult> => {
        const results: OfflineGiftSendResult[] = [];
        let consecutiveFailures = 0;
        let stoppedOnFailures = false;

        setError(false);
        setMessage("");

        for (const row of rows) {
            if (shouldStop()) break;

            const result = await sendOfflineTransaction(row);

            results.push(result);
            onProgress(results.length, result);

            consecutiveFailures = result.success ? 0 : consecutiveFailures + 1;

            if (consecutiveFailures >= MAX_CONSECUTIVE_GIFT_FAILURES) {
                stoppedOnFailures = true;
                break;
            }
        }

        await fetchProjectRespondents(page, rowsPerPage, searchTerm);

        // The caller reports the outcome (Gifts shows a result banner with every failure).
        return { results, stoppedOnFailures };
    }, [sendOfflineTransaction, fetchProjectRespondents, page, rowsPerPage, searchTerm]);

    useEffect(() => {
        fetchProjectRespondents(page, rowsPerPage, searchTerm);
    }, [projectId, page, rowsPerPage, searchTerm, statusFilter])

    return {
        offineProjectRespondents,
        loading,
        error,
        message,
        offlineTransactionSending,
        bulkOfflineTransactionSending,
        fetchAllPendingProjectRespondents,
        importOfflineProjectRespondents,
        removeProjectRespondent,
        addRespondent,
        updateRespondent,
        page,
        rowsPerPage,
        searchTerm,
        total,
        setSearchTerm,
        setPage,
        setRowsPerPage,
        statusFilter,
        setStatusFilter,
        statusCounts,
        qrEnabled,
        exportRespondents
    };
}