import { Page } from "@playwright/test";
import * as XLSX from "xlsx";
import { apiPath, capture, expect, signInAs, test } from "./support/test";
import { respondents } from "./support/mockApi";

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

test("a gift is sent the way the file says and its QR code can be shown", async ({ page, context }, testInfo) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    let row = { ...respondents[0], respondent_id: "GIFT-0001", employee_id: null, employee_name: null, province_name: null, price_level: 100000 };
    let method = "";
    await page.route(apiPath(`${PROJECT}/offline/respondents/show`), (route) => route.fulfill({ json: {
        data: [row], meta: { total: 1, last_page: 1, current_page: 1, status_counts: { pending: 1, success: 0, failed: 0, refused: 0 } },
    } }));
    await page.route(apiPath("/project-management/gotit/transaction"), (route) => {
        method = route.request().postDataJSON().delivery_method;
        row = { ...row, status: "success", can_show_qr: true };
        return route.fulfill({ json: { status_code: 900, message: "Success" } });
    });
    await page.route(apiPath(`${PROJECT}/offline/respondents/100/voucher-qr`), (route) => route.fulfill({ json: {
        data: { voucher_link: "https://v.gotit.vn/AbCd1234", qr_code: PIXEL, amount: 100000, expired_date: "2027-06-01" },
    } }));

    await page.goto(`${PROJECT}/gifts`);
    await expect(page.getByText("by QR code")).toBeVisible();
    await page.getByRole("button", { name: "Send gift" }).click();
    await page.getByRole("button", { name: "QR code" }).click();
    expect(method).toBe("qr");

    const dialog = page.getByRole("dialog", { name: "Voucher QR code" });
    await expect(dialog.getByRole("img", { name: "QR code of the voucher link" })).toBeVisible();
    await expect(dialog).toContainText("100,000 ₫");
    await expect(dialog).toContainText("Valid until 01 Jun 2027");
    await expect(dialog.getByRole("link", { name: "Download" })).toHaveAttribute("download", "qr-GIFT-0001.png");
    await dialog.getByRole("button", { name: "Copy link" }).click();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("https://v.gotit.vn/AbCd1234");
    await capture(page, testInfo, "gifts-qr", { fullPage: false });
});
