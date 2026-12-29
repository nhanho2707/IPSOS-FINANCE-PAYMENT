import { Page } from "@playwright/test";
import { apiPath, capture, expect, signInAs, test } from "./support/test";
import { gotitVouchers, voucherPage } from "./support/mockVouchers";

const API = "/transaction-management/gotit/vouchers";

// Keeps what was cancelled, as the API does.
async function serveVouchers(page: Page) {
    let vouchers = gotitVouchers;
    const sent: { step: string; body: Record<string, unknown> }[] = [];

    await page.route((url) => url.pathname.startsWith(`/api${API}`), (route) => {
        const url = new URL(route.request().url());
        const step = url.pathname.split("/").pop() ?? "";
        if (step === "vouchers") return route.fulfill({ json: voucherPage(vouchers, url.searchParams.get("status") ?? "success") });

        const body = route.request().postDataJSON();
        sent.push({ step, body });
        if (step === "lookup") {
            const found = vouchers.filter((item) => body.codes.includes(item.serial));
            return route.fulfill({ json: { data: found, missing: body.codes.filter((code: string) => !found.some((item) => item.serial === code)) } });
        }
        const [from, to] = step === "cancel" ? ["success", "cancelled"] : ["cancelled", "success"];
        const changed = vouchers.filter((item) => body.ids.includes(item.id) && item.status === from).map((item) => item.id);
        vouchers = vouchers.map((item) => (changed.includes(item.id) ? { ...item, status: to, cancelled_on: body.cancelled_on ?? null, cancelled_by: "Nhan Ho", cancel_note: body.note ?? null } : item));
        return route.fulfill({ json: { data: { changed, skipped: body.ids.length - changed.length } } });
    });
    return sent;
}

test.beforeEach(async ({ page }) => {
    await signInAs(page, "Finance");
});

test("a list from GotIt is pasted, checked and marked as cancelled", async ({ page }, testInfo) => {
    const sent = await serveVouchers(page);
    await page.goto("/transaction-manager/transactions?tab=vouchers");
    await expect(page.getByRole("tab", { name: /^Sent/ })).toContainText("3");
    await capture(page, testInfo, "vouchers");

    await page.getByRole("button", { name: "Find by list" }).click();
    await page.getByLabel("Codes").fill("GI26100014\nGI26100012, GI26100011\nGI26999999\n");
    await page.getByRole("button", { name: "Find 4 codes" }).click();
    const result = page.getByRole("alert").filter({ hasText: "2 vouchers found and selected." });
    await expect(result).toContainText("1 was already cancelled.");
    await expect(result).toContainText("1 code not found: GI26999999");
    await expect(page.getByText("300,000 ₫ in total")).toBeVisible();
    await capture(page, testInfo, "vouchers-found");

    await page.getByRole("region", { name: "Bulk actions" }).getByRole("button", { name: "Mark as cancelled" }).click();
    const dialog = page.getByRole("dialog", { name: "Mark as cancelled by GotIt" });
    await expect(dialog).toContainText("2 vouchers worth 300,000 ₫");
    await dialog.getByLabel("Note (optional)").fill("Email GotIt 02/11");
    const balance = page.waitForRequest((request) => request.url().includes("/gotit/account/gotit/view"));
    await dialog.getByRole("button", { name: "Mark as cancelled" }).click();
    await balance;
    await expect(page.getByText("2 vouchers marked as cancelled.")).toBeVisible();
    expect(sent[1]).toEqual({ step: "cancel", body: { ids: [12, 14], cancelled_on: "2026-11-02", note: "Email GotIt 02/11" } });

    await page.getByRole("tab", { name: /^Cancelled/ }).click();
    await expect(page.getByRole("row").filter({ hasText: "GI26100014" })).toContainText("Nhan Ho · Email GotIt 02/11");
    await expect(page.getByRole("row").filter({ hasText: "GI26100010" })).toContainText("Voucher được cancelled by GotIt ngày 20/03/2026");
    await capture(page, testInfo, "vouchers-cancelled");

    await page.getByRole("button", { name: "Undo" }).click();
    await expect(page.getByText("2 vouchers count as sent again.")).toBeVisible();
    await expect(page.getByRole("tab", { name: /^Cancelled/ })).toContainText("2");
});

test("one voucher is cancelled from its row and a wrong cancellation undone", async ({ page }) => {
    const sent = await serveVouchers(page);
    await page.goto("/transaction-manager/transactions?tab=vouchers");
    await page.getByRole("button", { name: /^Actions for IPSOS_7c1f13/ }).click();
    await page.getByRole("menuitem", { name: "Mark as cancelled" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Mark as cancelled" }).click();
    await expect(page.getByText("1 voucher marked as cancelled.")).toBeVisible();

    await page.getByRole("tab", { name: /^Cancelled/ }).click();
    await page.getByRole("button", { name: /^Actions for IPSOS_7c1f11/ }).click();
    await page.getByRole("menuitem", { name: "Undo cancellation" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Undo cancellation" }).click();
    await expect(page.getByText("1 voucher counts as sent again.")).toBeVisible();
    expect(sent.map(({ step, body }) => [step, body.ids])).toEqual([["cancel", [13]], ["restore", [11]]]);
});

test("a refused change keeps the dialog and says why, in Vietnamese", async ({ page, consoleErrors }, testInfo) => {
    await page.addInitScript(() => localStorage.setItem("language", "vi"));
    await page.route(apiPath(`${API}/cancel`), (route) => route.fulfill({ status: 422, json: { message: "Ngày huỷ không hợp lệ." } }));
    await page.goto("/transaction-manager/transactions?tab=vouchers");
    await page.getByRole("checkbox", { name: "Chọn các voucher ở trang này" }).check();
    await page.getByRole("button", { name: "Đánh dấu đã huỷ" }).first().click();
    const dialog = page.getByRole("dialog", { name: "Đánh dấu voucher bị GotIt huỷ" });
    await capture(page, testInfo, "vouchers-cancel-vi", { fullPage: false });
    await dialog.getByRole("button", { name: "Đánh dấu đã huỷ" }).click();
    await expect(dialog.getByText("Ngày huỷ không hợp lệ.")).toBeVisible();
    // The browser logs the refused request.
    consoleErrors.length = 0;
});
