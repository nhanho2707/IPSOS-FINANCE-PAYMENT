// One time a voucher was opened as a QR code, or an attempt that was stopped by the limit of the account.
export interface VoucherQrView {
    id: number;
    opened_by: string | null;
    opened_at: string | null;
    ip_address: string | null;
    result: "shown" | "blocked";
    reason: string | null;
}

// The openings before this one; `latest` holds the last ten of them.
export interface EarlierQrViews {
    count: number;
    latest: VoucherQrView[];
}

export interface VoucherQr {
    voucher_link: string;
    // PNG as a data URI.
    qr_code: string;
    amount: number;
    expired_date: string | null;
    earlier: EarlierQrViews;
}

// What asking for a code ends in: the code, a question for the reason, or the limit of the account.
export type VoucherQrAnswer =
    | { state: "shown"; voucher: VoucherQr }
    | { state: "reason"; earlier: EarlierQrViews }
    | { state: "blocked"; limit: VoucherQrLimit };

export interface VoucherQrLimit {
    // Respondents whose code this account opened.
    count: number;
    // Null for the limit of a day.
    minutes: number | null;
    retry_at: string;
}

// A row of the history of a project or a person.
export interface VoucherQrLogEntry extends VoucherQrView {
    order_code: string;
    amount: number;
    respondent_id: string | null;
    project_code: string | null;
    project_name: string | null;
}

export interface VoucherQrLogFilter {
    project_id?: number;
    // One person, in all projects.
    user_id?: number;
}
