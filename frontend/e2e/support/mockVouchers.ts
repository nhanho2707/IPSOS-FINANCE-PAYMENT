const voucher = (id: number, amount: number, created_at: string, rest: object = {}) => ({
    id, transaction_id: `IPSOS_7c1f${id}a2-4b0e`, serial: `GI26${100000 + id}`, amount, status: "success", status_text: "Voucher được cập nhật thành công.",
    cancelled_on: null as string | null, cancelled_by: null as string | null, cancel_note: null as string | null,
    respondent_id: `9146509${id}-1`, phone_number: `090****${100 + id}`, project_code: "VN2604", project_name: "Vinamilk Brand Health Tracking Q4", created_at, ...rest,
});

export const gotitVouchers = [
    voucher(14, 100000, "2026-10-28T03:20:00Z"),
    voucher(13, 50000, "2026-10-27T08:05:00Z"),
    voucher(12, 200000, "2026-10-26T02:41:00Z", { project_code: "VN2598", project_name: "Unilever Shampoo Concept Test – CLT" }),
    voucher(11, 100000, "2026-08-14T07:15:00Z", { status: "cancelled", status_text: "Voucher được cancelled by GotIt ngày 15/10/2026", cancelled_on: "2026-10-15", cancelled_by: "Lan Tran", cancel_note: "Email GotIt 14/10" }),
    // Marked in the database before the page existed.
    voucher(10, 50000, "2026-03-02T07:15:00Z", { status: "cancelled", status_text: "Voucher được cancelled by GotIt ngày 20/03/2026" }),
];

export const voucherPage = (vouchers: typeof gotitVouchers, status: string) => {
    const rows = vouchers.filter((item) => item.status === status);
    const count = (value: string) => vouchers.filter((item) => item.status === value).length;
    return { status_code: 200, message: "", data: rows, meta: { current_page: 1, last_page: 1, total: rows.length, counts: { success: count("success"), cancelled: count("cancelled") } } };
};
