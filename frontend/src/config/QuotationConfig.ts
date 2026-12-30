export interface UserDetail {
    id: number,
    name: string,
    email: string
};

export interface FieldOption {
    value: string | number;
    label: string;
    parent?: string | number;
}

// One row of the Excel template. A "section" or "repeater" holds its own fields.
export interface FieldSchema {
    name: string;
    label: string;
    placeholder?: string | null;
    type: string;
    required?: boolean;
    hidden: boolean;
    options?: FieldOption[] | null;
    fields?: FieldSchema[] | null;
}

export type FormValues = Record<string, unknown>;

export interface FeedbackThreadEntry {
    id?: number;
    type: 'feedback' | 'response';
    content: string | null;
    user_id: number | null;
    user_name: string;
    created_at: string;
    // only present when type === 'response'
    status?: 'resolved' | 'rejected';
}

export type FeedbackThread = FeedbackThreadEntry[];
export type FeedbacksMap = Record<string, FeedbackThread>;

export interface QuotationVersionData {
    id: number,
    version: number,
    status: string,
    quotation_data: FormValues | null,
    feedbacks: FeedbacksMap,
    // Whoever created a version cannot approve it.
    created_by_me: boolean,
    // Operations and estimated cost are frozen once the version is approved.
    operations_locked: boolean,
    created_user: UserDetail | null,
    created_at: string | null,
    submitted_user: UserDetail | null,
    submitted_at: string | null,
    fm_confirmed_user: UserDetail | null,
    fm_confirmed_at: string | null,
    approved_user: UserDetail | null,
    approved_at: string | null
}

export interface OperationsData {
    id: number,
    status: string,
    operations_data: FormValues | null,
    created_user: UserDetail | null, 
    created_at: string | null,
    approved_user: UserDetail | null,
    approved_at: string | null
}

export interface QuotationEvent {
    id: number;
    quotation_id: number | null;
    version: number;
    action: string;
    from_status: string | null;
    to_status: string | null;
    user_name: string | null;
    note: string | null;
    data: { from_version?: number; section?: string; status?: string; from_code?: string | null; to_code?: string } | null;
    created_at: string | null;
}

export const EDITABLE_STATUSES = ["draft", "rejected"];

// Feedback is written and answered only while a version waits for the Field Manager.
export const FEEDBACK_STATUS = "submitted";
