import { useCallback, useEffect, useRef, useState } from "react";
import axios from "axios";
import { ApiConfig } from "../config/ApiConfig";
import { FieldSchema, QuotationVersionData } from "../config/QuotationConfig";
import { ActionState } from "../components/Table/ReusableTable";
import i18n from "../i18n/i18n";
import { projectTypeOf } from "../pages/Project/Quotation/quotationSchema";

const get = async (url: string, projectId: number, params?: Record<string, string | number>) => {
    const response = await axios.get<FieldSchema[]>(url.replace("{projectId}", projectId.toString()), {
        headers: { "Authorization": `Bearer ${localStorage.getItem("authToken")}` },
        params,
    });
    return response.data;
};

// Each version has its own form: a submitted one keeps the form it was submitted with, a draft follows the template.
export function useQuotationSchema(projectId: number, version: QuotationVersionData | null) {
    const [ loadedForm, setLoadedForm ] = useState<{ versionId: number | undefined; fields: FieldSchema[] } | null>(null);
    const [ operationsSchema, setOperationsSchema ] = useState<FieldSchema[]>([]);
    const [ actionState, setActionState ] = useState<ActionState>({ type: "idle", loading: false, error: false, message: "" });
    // Answers can arrive out of order when versions are switched quickly.
    const latest = useRef(0);

    const versionId = version?.id;
    const status = version?.status;

    const load = useCallback(async (params: Record<string, string | number>) => {
        const request = ++latest.current;
        setActionState({ type: "fetch", loading: true, error: false, message: "" });
        try {
            const fields = await get(ApiConfig.project.getQuotationSchema, projectId, params);
            if (request !== latest.current) return;
            setLoadedForm({ versionId, fields });
            setActionState({ type: "fetch", loading: false, error: false, message: "" });
        } catch {
            if (request === latest.current) setActionState({ type: "fetch", loading: false, error: true, message: i18n.t("quotation.errors.form") });
        }
    }, [projectId, versionId]);

    const loadForVersion = useCallback(async () => {
        if (versionId) await load({ version_id: versionId });
    }, [load, versionId]);

    const loadForProjectType = useCallback((projectType: string) => load({ project_type: projectType }), [load]);

    useEffect(() => {
        loadForVersion();
    }, [loadForVersion, status]);

    const projectType = projectTypeOf(version?.quotation_data);

    useEffect(() => {
        if (!projectId || !versionId) return;
        let current = true;
        get(ApiConfig.project.getOperationsSchema, projectId, projectType ? { project_type: projectType } : undefined)
            .then((fields) => current && setOperationsSchema(fields))
            .catch(() => current && setActionState({ type: "fetch", loading: false, error: true, message: i18n.t("quotation.errors.form") }));
        return () => { current = false; };
    }, [projectId, versionId, projectType]);

    // Never the form of the version that was open before.
    const schema = loadedForm && loadedForm.versionId === versionId ? loadedForm.fields : null;

    return { schema, operationsSchema, actionState, loadForVersion, loadForProjectType };
}
