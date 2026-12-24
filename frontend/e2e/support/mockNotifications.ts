const PROJECT = { internal_code: "VN2604", project_name: "VINAMILK_BHT_Q4" };
const QUOTATION = "/project-management/projects/1/quotation";

const notification = (id: number, type: string, created_at: string, data: object | null, url = `${QUOTATION}?version=3`, read_at: string | null = null) => ({
    id, type, message: "Quotation v1 submitted for VN2604 - VINAMILK_BHT_Q4", data: data && { ...PROJECT, version: 3, ...data }, url, read_at, created_at,
});

const READ = "2026-10-30T02:00:00Z";

export const notifications = [
    notification(5, "quotation_feedback_added", "2026-11-02T01:48:00Z", { actor: "Huong Pham", section: "Khu vực thực hiện", note: "Đà Nẵng 90 mẫu trong 1 tuần là khó, có giãn timing được không?" }),
    notification(4, "quotation_feedback_answered", "2026-11-01T23:00:00Z", { actor: "Quang Le", count: 3, note: "Đã bổ sung." }),
    notification(3, "quotation_submitted", "2026-10-21T10:05:00Z", { actor: "Quang Le" }, undefined, READ),
    notification(2, "quotation_approved", "2026-10-06T08:20:00Z", { actor: "Thu Vo", version: 1 }, `${QUOTATION}?version=1`, READ),
    // Written before the details were stored.
    notification(1, "quotation_submitted", "2026-10-03T03:00:00Z", null, QUOTATION, READ),
];

export const notificationPage = (items: typeof notifications, page = 1, lastPage = 1) => ({
    status_code: 200, message: "", data: items, meta: { current_page: page, last_page: lastPage, total: items.length, unread: items.filter((item) => !item.read_at).length },
});
