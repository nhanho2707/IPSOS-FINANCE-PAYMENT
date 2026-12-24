export type DeliveryMethod = "sms" | "qr" | "email";

// The columns of an import file. Capitals, spaces and underscores in a header do not matter, so
// "delivery_method" and "DeliveryMethod" are the same column. The first name is the one in the sample file.
const IMPORT_COLUMNS = {
    phone_number: ["PhoneNumber"],
    // An amount in VND, or a level of the price table (main, booster_1...) in files made for surveys.
    price_level: ["Amount", "GiftAmount", "PriceLevel"],
    channel: ["Channel"],
    delivery_method: ["DeliveryMethod"],
    email: ["Email"],
    note: ["Note"],
    instance_id: ["InstanceID"],
    shell_chainid: ["Shell_ChainID"],
    location_id: ["SamplePoint"],
    province_name: ["Province"],
    employee_id: ["InterviewerID"],
    respondent_phone_number: ["RespondentPhoneNumber"],
} as const;

type ImportColumn = keyof typeof IMPORT_COLUMNS;

export type OfflineProjectRespondentImportPayload = Record<ImportColumn, string>;

const REQUIRED_COLUMNS: ImportColumn[] = ["phone_number", "price_level", "channel"];
const SAMPLE_COLUMNS: ImportColumn[] = ["phone_number", "price_level", "channel", "delivery_method", "email"];

export const IMPORT_SAMPLE_HEADERS: string[] = SAMPLE_COLUMNS.map((column) => IMPORT_COLUMNS[column][0]);

const headerKey = (header: string) => header.toLowerCase().replace(/[^a-z0-9]/g, "");

const findHeader = (headers: string[], column: ImportColumn): string | undefined => {
    const names = IMPORT_COLUMNS[column].map(headerKey);
    return names.map((name) => headers.find((header) => headerKey(header) === name)).find(Boolean);
};

export const missingImportColumns = (headers: string[]): string[] =>
    REQUIRED_COLUMNS.filter((column) => !findHeader(headers, column)).map((column) => IMPORT_COLUMNS[column][0]);

export const toImportRows = (sheetRows: Record<string, unknown>[], headers: string[]): OfflineProjectRespondentImportPayload[] => {
    const columns = (Object.keys(IMPORT_COLUMNS) as ImportColumn[]).map((column) => [column, findHeader(headers, column)] as const);

    return sheetRows
        .map((row) => Object.fromEntries(
            columns.map(([column, header]) => [column, header ? String(row[header] ?? "").trim() : ""])
        ) as OfflineProjectRespondentImportPayload)
        // Formatted-but-empty rows at the bottom of a long sheet still come back from sheet_to_json.
        .filter((row) => Object.values(row).some((value) => value !== ""));
};

// The four groups the API reports (stored survey and provider statuses collapse into these).
export type GiftStatus = "pending" | "success" | "refused" | "failed";

export type GiftStatusCounts = Record<GiftStatus, number>;

// "test" respondents are marked as received without paying through Vinnet or GotIt.
export type RespondentEnvironment = "live" | "test";

export interface OfflineImportResult {
    imported: number;
    live: number;
    test: number;
    // In VND, over all imported respondents.
    totalAmount: number;
    projectStatus: string | null;
}

export interface OfflineProjectRespondentData {
    id: number,
    respondent_id: string,
    shell_chainid: string,
    // Empty when the import file had only phone numbers and amounts.
    province_name: string | null,
    employee_id: string | null,
    employee_name?: string | null,
    respondent_phone_number: string,
    phone_number: string,
    email: string,
    status_label: string,
    status: GiftStatus,
    environment: RespondentEnvironment,
    token: string,
    // The gift amount in VND, despite the name: from the import file, or the price of the province and level.
    price_level: number | string
    channel: "vinnet" | "gotit" | "other"
    delivery_method: DeliveryMethod | null,
    note: string | null,
    // Null for survey respondents and for imports from before the author was recorded.
    created_by: string | null,
    created_at: string | null,
    edited_by: string | null,
    edited_at: string | null,
    can_edit: boolean,
    can_show_qr: boolean
};

// One respondent typed in on the Gifts page.
export interface GiftForm {
    phone_number: string;
    gift_amount: string;
    channel: "gotit" | "vinnet";
    delivery_method: DeliveryMethod;
    email: string;
    note: string;
}

export interface VoucherQr {
    voucher_link: string;
    // PNG as a data URI.
    qr_code: string;
    amount: number;
    expired_date: string | null;
}


export interface OfflineGiftSendResult {
    row: OfflineProjectRespondentData,
    success: boolean,
    message: string
};

export interface OfflineGiftBulkSendResult {
    results: OfflineGiftSendResult[],
    stoppedOnFailures: boolean
};
