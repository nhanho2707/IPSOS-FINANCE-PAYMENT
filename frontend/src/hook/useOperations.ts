import { useCallback, useEffect, useState } from "react";
import axios from "axios";
import { ActionState } from "../components/Table/ReusableTable";
import { FormValues, OperationsData } from "../config/QuotationConfig";
import { ApiConfig } from "../config/ApiConfig";
import i18n from "../i18n/i18n";

const authHeaders = () => ({
    "Content-Type": "application/json",
    "Authorization": `Bearer ${localStorage.getItem("authToken")}`,
});

const errorMessage = (error: unknown): string =>
    (axios.isAxiosError(error) && (error.response?.data?.message || error.response?.data?.error)) || i18n.t("quotation.errors.operations");

const operationsUrl = (url: string, projectId: number, versionId: number) =>
    url.replace("{projectId}", projectId.toString()).replace("{versionId}", versionId.toString());

export function useOperations(projectId: number, versionId: number | undefined) {
    const [ operations, setOperations ] = useState<OperationsData | null>(null);
    const [ actionState, setActionState ] = useState<ActionState>({ type: "idle", loading: false, error: false, message: "" });

    useEffect(() => {
        setOperations(null);
        if (!projectId || !versionId) return;

        let current = true;
        setActionState({ type: "fetch", loading: true, error: false, message: "" });
        axios.get<{ data: OperationsData | null }>(operationsUrl(ApiConfig.project.getOperations, projectId, versionId), { headers: authHeaders() })
            .then((response) => {
                if (!current) return;
                setOperations(response.data.data);
                setActionState({ type: "fetch", loading: false, error: false, message: "" });
            })
            .catch((error) => {
                if (current) setActionState({ type: "fetch", loading: false, error: true, message: errorMessage(error) });
            });

        return () => { current = false; };
    }, [projectId, versionId]);

    const saveOperations = useCallback(async (data: FormValues) => {
        if (!versionId) return;
        setActionState({ type: "update", loading: true, error: false, message: "" });
        try {
            const response = await axios.post<{ data: OperationsData }>(
                operationsUrl(ApiConfig.project.addOperations, projectId, versionId), { data }, { headers: authHeaders() }
            );
            setOperations(response.data.data);
            setActionState({ type: "update", loading: false, error: false, message: "" });
        } catch (error) {
            const message = errorMessage(error);
            setActionState({ type: "update", loading: false, error: true, message });
            throw new Error(message);
        }
    }, [projectId, versionId]);

    return { operations, actionState, saveOperations };
}
