import axios from "axios";
import dayjs from "dayjs";

interface ExportNameDetails {
    // Project code, "all_projects"...
    scope?: string;
    // The period the rows are from (YYYY-MM-DD). Without one the name carries the day of the export.
    from?: string | null;
    to?: string | null;
}

// Every Excel file is named the same way: what is in it, of which project, of which period.
export const exportFileName = (content: string, { scope, from, to }: ExportNameDetails = {}): string => {
    const period = from && to ? `${from}_to_${to}` : from ? `from_${from}` : to ? `until_${to}` : dayjs().format("YYYY-MM-DD");
    return `${[content, scope, period].filter(Boolean).join("_").replace(/[^\w-]+/g, "-")}.xlsx`;
};

// The project as people know it; one without a code yet is named by its number.
export const projectScope = (project: { id?: number; internal_code?: string | null } | null | undefined): string =>
    project?.internal_code || `project-${project?.id ?? ""}`;

// With responseType "blob" the server's JSON error arrives as a Blob and has to be read back as text.
const errorMessage = async (error: unknown): Promise<string> => {
    if (axios.isAxiosError(error) && error.response?.data instanceof Blob) {
        try {
            const body = JSON.parse(await error.response.data.text());
            return body.message || body.error || error.message;
        } catch {
            return error.message;
        }
    }
    return error instanceof Error ? error.message : String(error);
};

// Fetches a file made by the server and saves it. Throws an Error with the message to show.
export const downloadExport = async (url: string, params: object, fileName: string): Promise<void> => {
    try {
        const response = await axios.get(url, { params, responseType: "blob", headers: { Authorization: `Bearer ${localStorage.getItem("authToken")}` } });
        const objectUrl = window.URL.createObjectURL(new Blob([response.data]));
        const link = document.createElement("a");
        link.href = objectUrl;
        link.setAttribute("download", fileName);
        document.body.appendChild(link);
        link.click();
        link.remove();
        window.URL.revokeObjectURL(objectUrl);
    } catch (error) {
        throw new Error(await errorMessage(error));
    }
};
