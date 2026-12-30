import { Page } from "@playwright/test";
import * as XLSX from "xlsx";
import { apiPath, capture, expect, signInAs, test } from "./support/test";
import { respondents } from "./support/mockApi";
import { qrViews } from "./support/mockVouchers";

const PROJECT = "/project-management/projects/1";
// A 1x1 image: what is in the code is checked by the backend tests.
const PIXEL = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";

const importSheet = async (page: Page, rows: Record<string, unknown>[]) => {
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, XLSX.utils.json_to_sheet(rows), "Respondents");
    await page.locator('input[type="file"]').setInputFiles({
        name: "gifts.xlsx",
        mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        buffer: XLSX.write(book, { type: "buffer", bookType: "xlsx" }),
    });
};

test.beforeEach(async ({ page }) => {
    await signInAs(page, "Admin");
});

test("a file with phone numbers, amounts, channel and delivery method is imported", async ({ page }, testInfo) => {
    let sent: Record<string, string>[] = [];
    await page.route(apiPath(`${PROJECT}/offline/respondents/store`), (route) => {
        sent = route.request().postDataJSON().project_respondents;
        return route.fulfill({ json: { imported_count: 2, live_count: 2, test_count: 0, total_amount: 150000, project_status: "on going" } });
    });
    await page.goto(`${PROJECT}/gifts`);
    await importSheet(page, [
        { phone_number: 903412887, Amount: 100000, channel: "gotit", delivery_method: "qr" },
        { phone_number: "0912556201", Amount: "50.000", channel: "vinnet", delivery_method: "" },
    ]);

    await expect(page.getByText("Imported 2 respondents, 150,000 ₫ in gifts.", { exact: false })).toBeVisible();
    expect(sent[0]).toMatchObject({ phone_number: "903412887", price_level: "100000", channel: "gotit", delivery_method: "qr", instance_id: "", employee_id: "" });
    expect(sent[1]).toMatchObject({ price_level: "50.000", delivery_method: "" });
    await capture(page, testInfo, "gifts-imported", { fullPage: false });
});

test("a file without the needed columns and rows with mistakes say what to correct", async ({ page, consoleErrors }, testInfo) => {
    await page.route(apiPath(`${PROJECT}/offline/respondents/store`), (route) => route.fulfill({ status: 422, json: {
        errors: [{ row: 3, type: "QR_NEEDS_GOTIT", respondent_id: null }, { row: 5, type: "QR_NEEDS_GOTIT", respondent_id: null }, { row: 5, type: "SOMETHING_NEW", respondent_id: null }],
    } }));
    await page.goto(`${PROJECT}/gifts`);
    await importSheet(page, [{ PhoneNumber: "0903412887" }]);
    await expect(page.getByText("missing these columns: Amount, Channel")).toBeVisible();

    await importSheet(page, [{ PhoneNumber: "0903412887", PriceLevel: 100000, Channel: "vinnet", DeliveryMethod: "qr" }]);
    await expect(page.getByText("2 rows need to be corrected")).toBeVisible();
    await expect(page.getByText("QR codes only work with gotit: row 3, 5")).toBeVisible();
    await expect(page.getByText("SOMETHING_NEW: row 5")).toBeVisible();
    await capture(page, testInfo, "gifts-import-errors", { fullPage: false });
    // The browser logs every refused request, and the page logs the failed import.
    consoleErrors.length = 0;
});

test("the sample file has headers only", async ({ page }) => {
    await page.goto(`${PROJECT}/gifts`);
    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: "Sample file" }).click();
    const book = XLSX.readFile(await (await download).path());
    expect(XLSX.utils.sheet_to_json(book.Sheets[book.SheetNames[0]], { header: 1 })).toEqual([["PhoneNumber", "Amount", "Channel", "DeliveryMethod", "Email"]]);
});

test("the list shows where an email gift goes and is exported as it is filtered", async ({ page }, testInfo) => {
    const asked: string[] = [];
    await page.route(apiPath(`${PROJECT}/offline/respondents/export`), (route) => {
        asked.push(new URL(route.request().url()).search);
        return route.fulfill({ body: "xlsx" });
    });
    await page.goto(`${PROJECT}/gifts`);
    const byEmail = page.getByRole("row").filter({ hasText: "INS-48231" });
    await expect(byEmail).toContainText("by email");
    await expect(byEmail).toContainText("resp3@gmail.com");
    // The address is stored for this one too, but the gift goes by QR code.
    await expect(page.getByText("resp0@gmail.com")).toHaveCount(0);
    await capture(page, testInfo, "gifts-email", { fullPage: false });

    const all = page.waitForEvent("download");
    await page.getByRole("button", { name: "Export Excel" }).click();
    expect((await all).suggestedFilename()).toBe("gift_recipients_VN2604_2026-11-02.xlsx");

    await page.getByRole("tab", { name: /^Sent/ }).click();
    // The list follows a moment after the typing.
    const filtered = page.waitForResponse((response) => response.url().includes("searchTerm=0912"));
    await page.getByPlaceholder("Search phone number").fill("0912");
    await filtered;
    const sent = page.waitForEvent("download");
    await page.getByRole("button", { name: "Export Excel" }).click();
    expect((await sent).suggestedFilename()).toBe("gift_recipients_sent_VN2604_2026-11-02.xlsx");
    expect(asked).toEqual(["", "?searchTerm=0912&status=success"]);
});

test("an export that fails says why", async ({ page, consoleErrors }) => {
    await page.route(apiPath(`${PROJECT}/offline/respondents/export`), (route) => route.fulfill({ status: 500, json: { message: "Out of memory" } }));
    await page.goto(`${PROJECT}/gifts`);
    await page.getByRole("button", { name: "Export Excel" }).click();
    await expect(page.getByText("Export failed: Out of memory")).toBeVisible();
    consoleErrors.length = 0;
});

test("a gift is sent the way the file says and its QR code can be shown", async ({ page, context }, testInfo) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    let row = { ...respondents[0], respondent_id: "GIFT-0001", employee_id: null, employee_name: null, province_name: null, price_level: 100000 };
    let method = "";
    await page.route(apiPath(`${PROJECT}/offline/respondents/show`), (route) => route.fulfill({ json: {
        data: [row], meta: { total: 1, last_page: 1, current_page: 1, status_counts: { pending: 1, success: 0, failed: 0, refused: 0 }, qr_enabled: true },
    } }));
    await page.route(apiPath("/project-management/gotit/transaction"), (route) => {
        method = route.request().postDataJSON().delivery_method;
        row = { ...row, status: "success", can_show_qr: true };
        return route.fulfill({ json: { status_code: 900, message: "Success" } });
    });
    const opened: string[] = [];
    await page.route(apiPath(`${PROJECT}/offline/respondents/100/voucher-qr`), (route) => {
        opened.push(route.request().method());
        return route.fulfill({ json: { data: { voucher_link: "https://v.gotit.vn/AbCd1234", qr_code: PIXEL, amount: 100000, expired_date: "2027-06-01", earlier: { count: 0, latest: [] } } } });
    });

    await page.goto(`${PROJECT}/gifts`);
    await expect(page.getByText("by QR code")).toBeVisible();
    await page.getByRole("button", { name: "Send gift" }).click();
    await page.getByRole("button", { name: "QR code", exact: true }).click();
    expect(method).toBe("qr");

    const dialog = page.getByRole("dialog", { name: "Voucher QR code" });
    await expect(dialog.getByRole("img", { name: "QR code of the voucher link" })).toBeVisible();
    await expect(dialog).toContainText("100,000 ₫");
    await expect(dialog).toContainText("Valid until 01 Jun 2027");
    await expect(dialog.getByRole("link", { name: "Download" })).toHaveAttribute("download", "qr-GIFT-0001.png");
    await dialog.getByRole("button", { name: "Copy link" }).click();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("https://v.gotit.vn/AbCd1234");
    await expect(dialog).toContainText("This opening is recorded with your name.");
    // Opening it is written down, so the page asks once and only when somebody wants to see it.
    expect(opened).toEqual(["POST"]);
    await capture(page, testInfo, "gifts-qr", { fullPage: false });
});

test("respondents are added by hand one after the other", async ({ page, consoleErrors }, testInfo) => {
    const sent: Record<string, string>[] = [];
    await page.route(apiPath(`${PROJECT}/offline/respondents/show`), (route) => route.fulfill({ json: {
        data: respondents, meta: { total: 10, last_page: 1, current_page: 1, qr_enabled: true },
    } }));
    await page.route(apiPath(`${PROJECT}/offline/respondents/store`), (route) => {
        const [row] = route.request().postDataJSON().project_respondents;
        sent.push(row);
        return row.phone_number === "0911111111"
            ? route.fulfill({ status: 422, json: { errors: [{ row: 2, type: "DUPLICATE_PHONE_NUMBER", respondent_id: null }] } })
            : route.fulfill({ json: { imported_count: 1, live_count: 1, test_count: 0 } });
    });
    await page.goto(`${PROJECT}/gifts`);
    await page.getByRole("button", { name: "Add respondent" }).click();
    const dialog = page.getByRole("dialog", { name: "Add respondent" });

    await dialog.getByRole("button", { name: "Add respondent" }).click();
    await expect(dialog.getByText("Invalid phone number")).toBeVisible();
    expect(sent).toHaveLength(0);

    await dialog.getByLabel("Phone number").fill("0903 412 887");
    await dialog.getByLabel("Gift value (VND)").fill("85000");
    await expect(dialog.getByText("The amount must be a multiple of 10,000 VND, up to 5,000,000")).toBeVisible();
    await dialog.getByLabel("Gift value (VND)").fill("100000");
    await dialog.getByLabel("Delivery").click();
    await page.getByRole("option", { name: "QR code" }).click();
    await dialog.getByLabel("Note (optional)").fill("Bổ sung mẫu");
    await capture(page, testInfo, "gifts-add", { fullPage: false });
    await dialog.getByRole("button", { name: "Add and continue" }).click();
    await expect(page.getByText("Added 0903 412 887, 100,000 ₫. Not sent yet.")).toBeVisible();

    // Ready for the next phone number, with the same gift.
    await expect(dialog.getByLabel("Phone number")).toBeFocused();
    await expect(dialog.getByLabel("Phone number")).toHaveValue("");
    await page.keyboard.type("0911111111");
    await page.keyboard.press("Enter");
    await expect(dialog.getByText("The phone number is already in this project")).toBeVisible();
    await expect(dialog.getByLabel("Phone number")).toHaveValue("0911111111");
    expect(sent.map(({ phone_number, price_level, delivery_method, note }) => [phone_number, price_level, delivery_method, note])).toEqual([
        ["0903412887", "100000", "qr", "Bổ sung mẫu"], ["0911111111", "100000", "qr", "Bổ sung mẫu"],
    ]);

    // Vinnet has no link for a QR code.
    await dialog.getByLabel("Channel").click();
    await page.getByRole("option", { name: "Vinnet" }).click();
    await expect(dialog.getByRole("combobox", { name: "Delivery" })).toHaveText("SMS");
    consoleErrors.length = 0;
});

test("a waiting gift is edited, also when it was selected", async ({ page }, testInfo) => {
    let row = { ...respondents[0] };
    await page.route(apiPath(`${PROJECT}/offline/respondents/show`), (route) => route.fulfill({ json: {
        data: [row, respondents[2]], meta: { total: 2, last_page: 1, current_page: 1, status_counts: { pending: 1, success: 1, failed: 0, refused: 0 }, qr_enabled: true },
    } }));
    let sent: Record<string, string> = {};
    await page.route(apiPath(`${PROJECT}/offline/respondents/100`), (route) => {
        sent = route.request().postDataJSON();
        row = { ...row, phone_number: sent.phone_number, price_level: Number(sent.gift_amount) };
        return route.fulfill({ json: { data: row } });
    });
    await page.goto(`${PROJECT}/gifts`);
    await expect(page.getByRole("row").filter({ hasText: "INS-48210" })).toContainText("Bổ sung mẫu bị sót");
    await page.getByRole("checkbox", { name: "Select INS-48210" }).check();
    await expect(page.getByText("50,000 ₫ in total")).toBeVisible();

    await page.getByRole("button", { name: "Actions for INS-48210" }).click();
    await page.getByRole("menuitem", { name: "Edit gift" }).click();
    const dialog = page.getByRole("dialog", { name: "Edit gift of INS-48210" });
    await expect(dialog.getByRole("button", { name: "Add and continue" })).toHaveCount(0);
    await dialog.getByLabel("Phone number").fill("0903412888");
    await dialog.getByLabel("Gift value (VND)").fill("200000");
    await dialog.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("Saved 0903 412 888, 200,000 ₫.")).toBeVisible();
    await expect(page.getByText("200,000 ₫ in total")).toBeVisible();
    expect(sent).toMatchObject({ phone_number: "0903412888", gift_amount: "200000", channel: "gotit", delivery_method: "qr" });
    await capture(page, testInfo, "gifts-edited", { fullPage: false });

    // Already sent.
    await page.getByRole("button", { name: `Actions for ${respondents[2].respondent_id}` }).click();
    await expect(page.getByRole("menuitem", { name: "Edit gift" })).toHaveCount(0);
});

test("while QR codes are switched off, no code is shown and none can be chosen", async ({ page }, testInfo) => {
    let sent: Record<string, string> = {};
    await page.route(apiPath(`${PROJECT}/offline/respondents/100`), (route) => {
        sent = route.request().postDataJSON();
        return route.fulfill({ json: { data: { ...respondents[0], delivery_method: sent.delivery_method } } });
    });
    await page.goto(`${PROJECT}/gifts`);
    await expect(page.getByRole("row").filter({ hasText: "INS-48210" })).toBeVisible();
    await expect(page.getByRole("button", { name: "QR code", exact: true })).toHaveCount(0);

    // This gift was waiting to be handed over as a QR code.
    await page.getByRole("button", { name: "Actions for INS-48210" }).click();
    await page.getByRole("menuitem", { name: "Edit gift" }).click();
    const dialog = page.getByRole("dialog", { name: "Edit gift of INS-48210" });
    await expect(dialog.getByRole("combobox", { name: "Delivery" })).toHaveText("SMS");
    await dialog.getByRole("combobox", { name: "Delivery" }).click();
    await expect(page.getByRole("option")).toHaveText(["SMS", "Email"]);
    await capture(page, testInfo, "gifts-qr-off", { fullPage: false });
    await page.getByRole("option", { name: "SMS" }).click();
    await dialog.getByRole("button", { name: "Save" }).click();
    await expect(dialog).toBeHidden();
    expect(sent.delivery_method).toBe("sms");
});

test("a code that was opened before needs a reason, and the limit of an account is explained", async ({ page, consoleErrors }, testInfo) => {
    const rows = respondents.slice(0, 2).map((row, i) => ({ ...row, respondent_id: `GIFT-000${i + 1}`, status: "success", can_show_qr: true, can_edit: false }));
    await page.route(apiPath(`${PROJECT}/offline/respondents/show`), (route) => route.fulfill({ json: {
        data: rows, meta: { total: 2, last_page: 1, current_page: 1, status_counts: { pending: 0, success: 2, failed: 0, refused: 0 }, qr_enabled: true },
    } }));
    const earlier = { count: 12, latest: [qrViews[3], qrViews[5]] };
    const reasons: (string | undefined)[] = [];
    await page.route(apiPath(`${PROJECT}/offline/respondents/100/voucher-qr`), (route) => {
        const { reason } = route.request().postDataJSON();
        reasons.push(reason);
        return reason
            ? route.fulfill({ json: { data: { voucher_link: "https://v.gotit.vn/AbCd1234", qr_code: PIXEL, amount: 100000, expired_date: "2027-06-01", earlier } } })
            : route.fulfill({ status: 422, json: { status_code: 422, message: "Mã này đã được mở trước đó.", data: { earlier } } });
    });
    await page.route(apiPath(`${PROJECT}/offline/respondents/101/voucher-qr`), (route) => route.fulfill({ status: 429, json: {
        status_code: 429, message: "", data: { count: 20, minutes: 10, retry_at: "2026-11-02T02:10:00Z" },
    } }));

    await page.goto(`${PROJECT}/gifts`);
    await page.getByRole("button", { name: "QR code", exact: true }).first().click();
    const dialog = page.getByRole("dialog", { name: "Voucher QR code" });
    const show = dialog.getByRole("button", { name: "Show the code" });
    await expect(dialog).toContainText("Opened 12 times before");
    await expect(dialog.getByRole("listitem").first()).toContainText("Lan Tran");
    await expect(dialog.getByRole("listitem").first()).toContainText("“Khách làm mất mã, gửi lại qua Zalo”");
    await expect(dialog.getByRole("img")).toHaveCount(0);
    await expect(show).toBeDisabled();
    await dialog.getByLabel("Reason").fill("  ");
    await expect(show).toBeDisabled();
    await capture(page, testInfo, "gifts-qr-reason", { fullPage: false });

    await dialog.getByLabel("Reason").fill("Máy của đáp viên hết pin ");
    await page.keyboard.press("Enter");
    await expect(dialog.getByRole("img", { name: "QR code of the voucher link" })).toBeVisible();
    await expect(dialog).toContainText("Opened 12 times before");
    expect(reasons).toEqual([undefined, "Máy của đáp viên hết pin"]);
    await capture(page, testInfo, "gifts-qr-opened-before", { fullPage: false });
    await dialog.getByRole("button", { name: "Close" }).click();

    await page.getByRole("button", { name: "QR code", exact: true }).last().click();
    await expect(dialog.getByRole("alert")).toContainText("You opened the codes of 20 respondents within 10 minutes, the limit for one account.");
    await expect(dialog.getByRole("alert")).toContainText("The other Admins have been told.");
    await expect(dialog.getByRole("link")).toHaveCount(0);
    await expect(dialog.getByRole("button", { name: "Copy link" })).toHaveCount(0);
    await capture(page, testInfo, "gifts-qr-limit", { fullPage: false });
    consoleErrors.length = 0;
});

test("a respondent whose gift was sent meanwhile is not removed", async ({ page, consoleErrors }) => {
    await page.route(apiPath(`${PROJECT}/offline/respondents/100/destroy`), (route) => route.fulfill({ status: 409, json: { success: false, message: "" } }));
    await page.goto(`${PROJECT}/gifts`);
    await page.getByRole("button", { name: "Actions for INS-48210" }).click();
    await page.getByRole("menuitem", { name: "Remove respondent" }).click();
    await page.getByRole("button", { name: "Remove", exact: true }).click();
    await expect(page.getByText("Only respondents still waiting for a gift can be removed")).toBeVisible();
    consoleErrors.length = 0;
});

test("the alert about a reached limit leads to the vouchers that person opened", async ({ page, context }, testInfo) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    const data = { actor: "Lan Tran", count: 20, minutes: 10, internal_code: "VN2604", project_name: "VINAMILK_BHT_Q4" };
    await page.route(apiPath("/notifications"), (route) => route.fulfill({ json: {
        data: [
            { id: 9, type: "voucher_qr_limit", message: "", data, url: `${PROJECT}/gifts?qr_by=2`, read_at: null, created_at: "2026-11-02T01:52:00Z" },
            { id: 8, type: "voucher_qr_limit", message: "", data: { ...data, count: 100, minutes: null }, url: null, read_at: "2026-10-31T02:00:00Z", created_at: "2026-10-30T08:00:00Z" },
        ],
        meta: { current_page: 1, last_page: 1, unread: 1 },
    } }));
    const asked: string[] = [];
    await page.route(apiPath("/project-management/voucher-qr-views"), (route) => {
        const query = new URL(route.request().url()).searchParams;
        asked.push(query.toString());
        const views = query.get("user_id") ? qrViews.slice(0, 4) : qrViews;
        return route.fulfill({ json: { data: views, meta: { total: views.length } } });
    });

    await page.goto(`${PROJECT}/overview`);
    await page.getByRole("button", { name: /^Notifications/ }).click();
    const bell = page.getByRole("dialog", { name: "Notifications" });
    await expect(bell.getByRole("listitem").last()).toContainText("Lan Tran opened the voucher QR codes of 100 respondents in one day and was stopped");
    await bell.getByText("Lan Tran opened the voucher QR codes of 20 respondents within 10 minutes and was stopped").click();

    const drawer = page.getByRole("dialog", { name: "QR code history" });
    await expect(drawer).toContainText("Voucher codes opened by Lan Tran, in all projects");
    await expect(drawer.getByRole("row")).toHaveCount(5);
    await expect(drawer.getByRole("row").nth(1)).toContainText("Stopped");
    await capture(page, testInfo, "gifts-qr-history", { fullPage: false });

    // Only the vouchers that were really shown, one per line, the way "Find by list" of the GotIt vouchers takes them.
    await drawer.getByRole("button", { name: "Copy 3 order codes" }).click();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("IPSOS_VN2604_7104\nIPSOS_VN2604_7103\nIPSOS_VN2604_7101");
    await drawer.getByRole("button", { name: "Close" }).click();
    await expect(drawer).toBeHidden();
    await expect(page).toHaveURL(new RegExp(`${PROJECT}/gifts$`));

    await page.getByRole("button", { name: "QR code history" }).click();
    await expect(drawer).toContainText("Who opened the voucher codes of this project");
    await expect(drawer.getByRole("row")).toHaveCount(7);
    // The dev server runs effects of a freshly loaded page twice.
    expect([...new Set(asked)]).toEqual(["user_id=2&page=1&per_page=100", "project_id=1&page=1&per_page=100"]);
});
