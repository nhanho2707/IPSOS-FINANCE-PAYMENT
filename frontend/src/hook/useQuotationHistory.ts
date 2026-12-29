import { useCallback, useEffect, useState } from "react";
import axios from "axios";
import { ApiConfig } from "../config/ApiConfig";
import { QuotationEvent } from "../config/QuotationConfig";
import { ActionState } from "../components/Table/ReusableTable";
import i18n from "../i18n/i18n";

// The steps of every version of the project, newest first. `revision` changes when a step was taken here.
export function useQuotationHistory(projectId: number, revision: string) {
    const [ events, setEvents ] = useState<QuotationEvent[]>([]);
    const [ actionState, setActionState ] = useState<ActionState>({ type: "idle", loading: false, error: false, message: "" });

    const fetchEvents = useCallback(async () => {
        if (!projectId) return;
        try {
            const url = ApiConfig.project.viewQuotationEvents.replace("{projectId}", projectId.toString());
            const response = await axios.get<{ data: QuotationEvent[] }>(url, {
                headers: { "Authorization": `Bearer ${localStorage.getItem("authToken")}` },
            });
            setEvents(response.data.data);
            setActionState({ type: "fetch", loading: false, error: false, message: "" });
        } catch {
            setActionState({ type: "fetch", loading: false, error: true, message: i18n.t("quotation.errors.history") });
        }
    }, [projectId]);

    useEffect(() => {
        fetchEvents();
    }, [fetchEvents, revision]);

    return { events, actionState, fetchEvents };
}
