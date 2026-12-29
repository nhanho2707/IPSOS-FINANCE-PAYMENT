import { useCallback, useEffect, useState } from "react";
import axios, { AxiosRequestConfig } from "axios";
import { ApiConfig } from "../config/ApiConfig";
import { FormValues, QuotationVersionData } from "../config/QuotationConfig";
import { ActionState } from "../components/Table/ReusableTable";
import i18n from "../i18n/i18n";

type ErrorKey = "versions" | "load" | "update" | "delete" | "clone" | "submit" | "confirmFm" | "approve" | "withdraw" | "feedback" | "response";

const authHeaders = () => ({
    "Content-Type": "application/json",
    "Authorization": `Bearer ${localStorage.getItem("authToken")}`,
});

const errorMessage = (error: unknown, key: ErrorKey): string =>
    (axios.isAxiosError(error) && (error.response?.data?.message || error.response?.data?.error)) || i18n.t(`quotation.errors.${key}`);

// Every action answers with the version it changed. A refused one throws an Error with the message to show.
export function useQuotation(projectId: number) {
    const [ versions, setVersions ] = useState<QuotationVersionData[]>([]);
    const [ selectedId, setSelectedId ] = useState<number | null>(null);
    const [ loaded, setLoaded ] = useState(false);
    const [ actionState, setActionState ] = useState<ActionState>({ type: "idle", loading: false, error: false, message: "" });

    const selectedVersion = versions.find((version) => version.id === selectedId) ?? versions[0] ?? null;
    const versionId = selectedVersion?.id;

    const fetchVersions = useCallback(async () => {
        if (!projectId) return;
        try {
            const url = ApiConfig.project.viewQuotationVersions.replace("{projectId}", projectId.toString());
            const response = await axios.get<{ versions: QuotationVersionData[] }>(url, { headers: authHeaders() });
            setVersions(response.data.versions);
            setActionState({ type: "fetch", loading: false, error: false, message: "" });
        } catch (error) {
            setActionState({ type: "fetch", loading: false, error: true, message: errorMessage(error, "versions") });
        } finally {
            setLoaded(true);
        }
    }, [projectId]);

    const send = useCallback(async <T,>(type: ActionState["type"], key: ErrorKey, url: string, config: AxiosRequestConfig): Promise<T> => {
        setActionState({ type, loading: true, error: false, message: "" });
        try {
            const response = await axios.request<T>({
                url: url.replace("{projectId}", projectId.toString()).replace("{versionId}", String(versionId ?? "")),
                headers: authHeaders(),
                ...config,
            });
            setActionState({ type, loading: false, error: false, message: "" });
            return response.data;
        } catch (error) {
            const message = errorMessage(error, key);
            setActionState({ type, loading: false, error: true, message });
            // Someone else may have moved this version on; show where it is now.
            if (axios.isAxiosError(error) && [404, 409].includes(error.response?.status ?? 0)) await fetchVersions();
            throw new Error(message);
        }
    }, [projectId, versionId, fetchVersions]);

    const replaceVersion = useCallback((version: QuotationVersionData) => {
        setVersions((current) => current.map((item) => (item.id === version.id ? version : item)));
        return version;
    }, []);

    const prependVersion = useCallback((version: QuotationVersionData) => {
        setVersions((current) => [version, ...current]);
        setSelectedId(version.id);
        return version;
    }, []);

    const createVersion = useCallback(async (data: FormValues) => {
        const response = await send<{ quotation: QuotationVersionData }>("import", "load", ApiConfig.project.addQuotation, { method: "POST", data: { data } });
        return prependVersion(response.quotation);
    }, [send, prependVersion]);

    const cloneVersion = useCallback(async (sourceId: number) => {
        const url = ApiConfig.project.cloneQuotationVersion.replace("{versionId}", sourceId.toString());
        const response = await send<{ data: QuotationVersionData }>("clone", "clone", url, { method: "POST" });
        return prependVersion(response.data);
    }, [send, prependVersion]);

    const saveDraft = useCallback(async (data: FormValues) => {
        const response = await send<{ quotation: QuotationVersionData }>("update", "update", ApiConfig.project.updateQuotation, { method: "PUT", data: { data } });
        return replaceVersion(response.quotation);
    }, [send, replaceVersion]);

    const deleteVersion = useCallback(async () => {
        await send("delete", "delete", ApiConfig.project.destroyQuotationVersion, { method: "DELETE" });
        setSelectedId(null);
        await fetchVersions();
    }, [send, fetchVersions]);

    const act = useCallback(async (key: ErrorKey, url: string, method: "PUT" | "POST", data?: Record<string, unknown>) =>
        replaceVersion((await send<{ data: QuotationVersionData }>("update", key, url, { method, data })).data),
    [send, replaceVersion]);

    const submitVersion = useCallback(() => act("submit", ApiConfig.project.submitQuotationVersion, "PUT"), [act]);
    const confirmFmVersion = useCallback(() => act("confirmFm", ApiConfig.project.confirmFmQuotationVersion, "PUT"), [act]);
    const approveVersion = useCallback(() => act("approve", ApiConfig.project.approveQuotationVersion, "PUT"), [act]);

    const withdrawVersion = useCallback((reason: string) =>
        act("withdraw", ApiConfig.project.withdrawQuotationVersion, "POST", { reason: reason || null }), [act]);

    const addFeedback = useCallback((section: string, content: string) =>
        act("feedback", ApiConfig.project.saveQuotationFeedback, "PUT", { section, content }), [act]);

    const answerFeedback = useCallback((section: string, status: "resolved" | "rejected", content: string) =>
        act("response", ApiConfig.project.saveQuotationFeedbackResponse, "PUT", { section, status, content: content || null }), [act]);

    useEffect(() => {
        setLoaded(false);
        setSelectedId(null);
        fetchVersions();
    }, [fetchVersions]);

    return {
        actionState,
        loaded,
        versions,
        selectedVersion,
        selectVersion: setSelectedId,
        fetchVersions,
        createVersion,
        cloneVersion,
        saveDraft,
        deleteVersion,
        submitVersion,
        confirmFmVersion,
        approveVersion,
        withdrawVersion,
        addFeedback,
        answerFeedback,
    };
}
