import * as XLSX from "xlsx";
import { apiPath, capture, expect, FIXED_NOW, signInAs, test } from "./support/test";
import { projects } from "./support/mockApi";

const PROJECTS = "/project-management/projects";
const PROJECT = `${PROJECTS}/1`;

test.describe("signed out", () => {
    test("login", async ({ page }, testInfo) => {
        await page.goto("/login");
        await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
        await expect(page.getByRole("button", { name: "Sign in" })).toBeDisabled();
        await capture(page, testInfo, "login");
    });

    test("unknown page shows the not-found screen", async ({ page }, testInfo) => {
        await page.goto("/does-not-exist");
        await expect(page.getByText("Page not found")).toBeVisible();
        await capture(page, testInfo, "error-404");
    });
});

test.describe("admin", () => {
    test.beforeEach(async ({ page }) => {
        await signInAs(page, "Admin");
    });

    test("projects list with status tabs", async ({ page }, testInfo) => {
        await page.goto(PROJECTS);
        await expect(page.getByRole("heading", { name: "Projects", level: 1 })).toBeVisible();
        await expect(page.getByRole("tab", { name: /In field\s*12/ })).toBeVisible();
        await expect(page.getByText("Vinamilk Brand Health Tracking Q4")).toBeVisible();
        await expect(page.getByRole("combobox", { name: /Rows per page/ })).toHaveText("25");
        await capture(page, testInfo, "projects");

        await page.getByRole("tab", { name: /In field/ }).click();
        await expect(page.getByText("Heineken On-Trade Retail Audit")).toBeHidden();
    });

    test("command palette opens a project", async ({ page }) => {
        await page.goto(PROJECTS);
        await expect(page.getByRole("heading", { name: "Projects", level: 1 })).toBeVisible();
        await page.keyboard.press("Control+k");
        await page.keyboard.type("vina");
        await expect(page.getByRole("option", { name: /Vinamilk Brand Health Tracking Q4/ })).toBeVisible();
        await page.keyboard.press("Enter");
        await expect(page).toHaveURL(/\/projects\/1\/overview$/);
    });

    test("project overview", async ({ page }, testInfo) => {
        await page.goto(`${PROJECT}/overview`);
        await expect(page.getByRole("heading", { name: "Overview", level: 1 })).toBeVisible();
        await expect(page.getByText("612 / 900")).toBeVisible();
        await expect(page.getByText("12 failed")).toBeVisible();
        await capture(page, testInfo, "project-overview");
    });

    test("gifts: tabs, failure reason and bulk selection", async ({ page }, testInfo) => {
        await page.goto(`${PROJECT}/gifts`);
        await expect(page.getByRole("tab", { name: /Failed\s*12/ })).toBeVisible();
        await expect(page.getByText("12 gifts failed.", { exact: false })).toBeVisible();

        await page.getByRole("checkbox", { name: "Select INS-48210" }).check();
        await expect(page.getByText("1 respondent selected")).toBeVisible();
        await expect(page.getByText("50,000 ₫ in total")).toBeVisible();
        await capture(page, testInfo, "gifts-bulk");

        await page.getByRole("tab", { name: /Failed/ }).click();
        await expect(page.getByText("Insufficient merchant balance")).toBeVisible();
    });

    test("gifts: test respondents are labelled and an import with tests says why", async ({ page }, testInfo) => {
        await page.route(apiPath(`${PROJECT}/offline/respondents/store`), (route) => route.fulfill({
            json: { status_code: 900, message: "Import successfully", imported_count: 2, live_count: 1, test_count: 1, project_status: "in coming" },
        }));
        await page.goto(`${PROJECT}/gifts`);

        await expect(page.getByRole("row").filter({ hasText: "INS-48252" }).getByText("Test", { exact: true })).toBeVisible();
        await expect(page.getByRole("row").filter({ hasText: "INS-48210" }).getByText("Test", { exact: true })).toHaveCount(0);

        const sheet = XLSX.utils.json_to_sheet([
            { InstanceID: "9001", Shell_ChainID: "SC1", SamplePoint: "HN_A1", Province: "Hà Nội", InterviewerID: "HN001", RespondentPhoneNumber: "0901234567", PhoneNumber: "0901234567", Email: "", PriceLevel: "main", Channel: "vinnet" },
            { InstanceID: "9002", Shell_ChainID: "SC1", SamplePoint: "_defaultsp", Province: "Hà Nội", InterviewerID: "HN001", RespondentPhoneNumber: "0907654321", PhoneNumber: "0907654321", Email: "", PriceLevel: "main", Channel: "vinnet" },
        ]);
        const book = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(book, sheet, "Respondents");
        await page.locator('input[type="file"]').setInputFiles({
            name: "respondents.xlsx",
            mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            buffer: XLSX.write(book, { type: "buffer", bookType: "xlsx" }),
        });

        const banner = page.getByRole("alert").filter({ hasText: "Imported 2 respondents: 1 live, 1 test" });
        await expect(banner).toBeVisible();
        await expect(banner).toContainText("This project is Upcoming");
        await capture(page, testInfo, "gifts-import-with-tests", { fullPage: false });
    });

    test("finance overview", async ({ page }, testInfo) => {
        await page.goto("/transaction-manager/transactions");
        await expect(page.getByRole("heading", { name: "Finance", level: 1 })).toBeVisible();
        await expect(page.getByText("Low balance")).toBeVisible();
        await expect(page.getByText(/weeks? left at the last 30 days' spending\. Runs out around/).first()).toBeVisible();
        await expect(page.getByRole("heading", { name: "Gifts paid" })).toBeVisible();
        await expect(page.getByRole("button", { name: /^VN2555 Grab Food Delivery NPS Tracker/ })).toBeVisible();
        await capture(page, testInfo, "finance");

        // A project in the ranking opens the analysis for that project and the same period.
        await page.getByRole("button", { name: /^VN2555 Grab Food Delivery NPS Tracker/ }).click();
        await expect(page).toHaveURL(/tab=analysis&project=6&from=2026-08-05&to=2026-11-02/);
        await expect(page.getByRole("combobox", { name: "Project" })).toHaveValue("VN2555 - Grab Food Delivery NPS Tracker");

        await page.getByRole("tab", { name: "Exports" }).click();
        await expect(page.getByRole("heading", { name: "Export transactions" })).toBeVisible();
        await expect(page).toHaveURL(/tab=exports$/);
        const cancelled = page.waitForEvent("download");
        await page.getByRole("button", { name: "Export all cancelled vouchers" }).click();
        expect((await cancelled).suggestedFilename()).toBe("cancelled_vouchers_all_2026-11-02.xlsx");

        // The cancelled ones of the chosen projects only.
        const [byDate, byProject] = [page.getByRole("button", { name: "Cancelled only" }).first(), page.getByRole("button", { name: "Cancelled only" }).last()];
        await expect(byProject).toBeDisabled();
        await page.getByRole("combobox", { name: "Projects" }).click();
        await page.getByRole("option", { name: /VN2555/ }).click();
        await page.keyboard.press("Escape");
        const projectRequest = page.waitForRequest((request) => request.url().includes("/cancelled-vouchers/export"));
        const projectFile = page.waitForEvent("download");
        await byProject.click();
        expect([...new URL((await projectRequest).url()).searchParams]).toEqual([["project_ids[]", "6"]]);
        expect((await projectFile).suggestedFilename()).toBe("cancelled_vouchers_VN2555_2026-11-02.xlsx");

        await page.getByRole("textbox", { name: "Dates" }).click();
        await page.getByRole("button", { name: "Last month" }).click();
        const dateRequest = page.waitForRequest((request) => request.url().includes("/cancelled-vouchers/export"));
        const dateFile = page.waitForEvent("download");
        await byDate.click();
        const params = new URL((await dateRequest).url()).searchParams;
        expect([...params]).toEqual([["from_date", "2026-10-01 00:00:00"], ["to_date", "2026-10-31 23:59:59"]]);
        expect((await dateFile).suggestedFilename()).toBe("cancelled_vouchers_2026-10-01_to_2026-10-31.xlsx");
        await capture(page, testInfo, "finance-exports", { fullPage: false });
    });

    test("finance: GotIt deposits are added with a note and listed in the history", async ({ page }, testInfo) => {
        await page.goto("/transaction-manager/transactions");

        await page.getByRole("button", { name: "Add deposit" }).click();
        const dialog = page.getByRole("dialog", { name: "Add GotIt deposit" });
        await dialog.getByLabel("Amount (VND)").fill("50000000");
        await dialog.getByLabel("Note (optional)").fill("Bank transfer FT26306002");
        const saved = page.waitForRequest((request) => request.url().endsWith("/gotit/account/store"));
        await dialog.getByRole("button", { name: "Add deposit" }).click();
        expect((await saved).postDataJSON()).toEqual({ account_type: "gotit", amount: "50000000", note: "Bank transfer FT26306002" });
        await expect(page.getByText("Deposit of 50,000,000 ₫ added to the GotIt account.")).toBeVisible();
        await capture(page, testInfo, "finance-deposit-undo", { fullPage: false });

        // Undo straight from the confirmation voids the deposit just added.
        const undone = page.waitForRequest((request) => request.url().endsWith("/gotit/account/deposits/6/void"));
        await page.getByRole("button", { name: "Undo" }).click();
        expect((await undone).postDataJSON()).toEqual({ reason: "Undone right after adding" });
        await expect(page.getByText("Deposit of 50,000,000 ₫ undone. It stays in the history as voided.")).toBeVisible();

        await page.getByRole("button", { name: "Deposit history" }).click();
        const history = page.getByRole("dialog", { name: "GotIt deposit history" });
        await expect(history.getByRole("row")).toHaveCount(6);
        await expect(history.getByRole("row").nth(1)).toContainText("800,000,000 ₫");
        await expect(history.getByRole("row").nth(1)).toContainText("Voided by Thu Vo");
        await expect(history.getByRole("row").nth(1)).toContainText("Typed 800,000,000 instead of 100,000,000");
        await expect(history.getByRole("row").nth(1).getByRole("button", { name: "More actions" })).toHaveCount(0);
        await expect(history.getByRole("row").nth(2)).toContainText("100,000,000 ₫");
        await expect(history.getByRole("row").nth(2)).toContainText("Thu Vo");
        await expect(history.getByRole("row").nth(2)).toContainText("Bank transfer FT26305811");
        await expect(history.getByRole("row").nth(5)).toContainText("Not recorded");
        await capture(page, testInfo, "finance-deposit-history");

        // Voiding from the history asks for a reason.
        await history.getByRole("row").nth(3).getByRole("button", { name: "More actions" }).click();
        await page.getByRole("menuitem", { name: "Void deposit" }).click();
        const voidDialog = page.getByRole("dialog", { name: "Void this deposit?" });
        await expect(voidDialog).toContainText("80,000,000 ₫ added on");
        await expect(voidDialog.getByRole("button", { name: "Void deposit" })).toBeDisabled();
        await voidDialog.getByLabel("Reason").fill("Duplicate of the September transfer");
        await capture(page, testInfo, "finance-deposit-void", { fullPage: false });
        const voidRequest = page.waitForRequest((request) => request.url().endsWith("/gotit/account/deposits/3/void"));
        await voidDialog.getByRole("button", { name: "Void deposit" }).click();
        expect((await voidRequest).postDataJSON()).toEqual({ reason: "Duplicate of the September transfer" });
        await expect(page.getByText("Deposit of 80,000,000 ₫ voided.")).toBeVisible();
        await expect(voidDialog).toBeHidden();
    });

    test("finance analysis: charts filter each other and the interviews export", async ({ page }, testInfo) => {
        await page.goto("/transaction-manager/transactions?tab=analysis");
        await expect(page.getByRole("heading", { name: "By interviewer" })).toBeVisible();
        await expect(page.getByRole("heading", { name: "By project" })).toBeVisible();
        await expect(page.getByText("vs previous 30 days").first()).toBeVisible();
        await capture(page, testInfo, "finance-analysis");

        // Sorting by reviews brings the interviewer who sends gifts early to the top.
        const interviewers = page.getByRole("table").filter({ hasText: "Interviewer ID" }).first();
        await interviewers.getByRole("button", { name: "To review" }).click();
        await expect(interviewers.getByRole("row").nth(1)).toContainText("HN007");

        await interviewers.getByRole("button", { name: /^HN007/ }).click();
        await expect(page).toHaveURL(/pvv=HN007/);
        await expect(page.getByRole("button", { name: /Interviewer: HN007/ })).toBeVisible();

        await page.getByRole("button", { name: /^Before the interview ended/ }).click();
        await expect(page).toHaveURL(/wait=early/);
        await expect(page.getByRole("button", { name: /Wait: Before the interview ended/ })).toBeVisible();

        const review = page.getByRole("table").filter({ hasText: "Gift received" });
        await expect(review.getByRole("row").nth(1)).toContainText("HN007");
        await capture(page, testInfo, "finance-analysis-filtered");

        await review.getByRole("row").nth(1).click();
        const drawer = page.getByRole("dialog");
        await expect(drawer.getByRole("heading", { name: "Timeline" })).toBeVisible();
        await expect(drawer.getByText(/before the interview ended/)).toBeVisible();
        await capture(page, testInfo, "interview-drawer", { fullPage: false });
        await drawer.getByRole("button", { name: "Close" }).click();

        const download = page.waitForEvent("download");
        await page.getByRole("button", { name: "Export Excel" }).last().click();
        expect((await download).suggestedFilename()).toBe("interviews_to_review_all-projects_2026-10-04_to_2026-11-02.xlsx");

        await page.getByRole("button", { name: "Reset" }).click();
        await expect(page).not.toHaveURL(/pvv=|wait=/);
        await expect(page.getByRole("button", { name: /Interviewer: HN007/ })).toHaveCount(0);
    });

    test("project statistics: keyboard on the week grid and the interviewer export", async ({ page }, testInfo) => {
        await page.goto(`${PROJECT}/transaction-statistics`);
        await expect(page.getByRole("heading", { name: "By interviewer" })).toBeVisible();
        await expect(page.getByRole("heading", { name: "By project" })).toHaveCount(0);
        await capture(page, testInfo, "project-statistics");

        const grid = page.getByRole("group", { name: /Interviews started by weekday and hour/ });
        await grid.focus();
        for (let step = 0; step < 15; step++) await grid.press("ArrowRight");
        await expect(page.getByRole("status")).toContainText("Mon, 14:00–15:00");
        await grid.press("Enter");
        await expect(page).toHaveURL(/wd=1&hr=14/);
        await expect(page.getByRole("button", { name: /Time: Mon, 14:00–15:00/ })).toBeVisible();

        await page.getByRole("tab", { name: /All interviews/ }).click();
        await page.getByPlaceholder("Search ID, phone or interviewer").fill("SG001");
        const interviews = page.getByRole("table").filter({ hasText: "Gift received" });
        await expect(interviews.getByRole("row").nth(1)).toContainText("SG001");

        const download = page.waitForEvent("download");
        await page.getByRole("button", { name: "Export Excel" }).first().click();
        expect((await download).suggestedFilename()).toBe("interviews_by_interviewer_VN2604_2026-11-02.xlsx");
    });

    test("accounts row menu and history drawer", async ({ page }, testInfo) => {
        await page.goto("/account-management/accounts");
        await expect(page.getByRole("heading", { name: "Accounts", level: 1 })).toBeVisible();
        await capture(page, testInfo, "accounts");

        await page.getByRole("button", { name: "Actions for nhan.ho@ipsos.com" }).click();
        await page.getByRole("menuitem", { name: "View history" }).click();
        await expect(page.getByRole("dialog", { name: "Account history" })).toBeVisible();
    });

    test("settings edit dialog", async ({ page }) => {
        await page.goto(`${PROJECT}/settings`);
        await page.getByRole("button", { name: "Edit" }).click();
        const dialog = page.getByRole("dialog", { name: "Edit project information" });
        await expect(dialog.getByLabel("Internal code")).toHaveValue("VN2604");
        await expect(dialog).toContainText("Also changes the code in this project’s quotations.");
        await expect(dialog).toContainText("Also changes the name in this project’s quotations.");
    });

    test("sample size and gift prices are edited in place", async ({ page }, testInfo) => {
        let sent: Record<string, unknown> | null = null;
        await page.route(apiPath(`${PROJECT}/provinces/prices`), (route) => {
            if (route.request().method() !== "PUT") return route.fallback();
            sent = route.request().postDataJSON();
            return route.fulfill({ json: { status_code: 200, message: "OK" } });
        });
        await page.goto(`${PROJECT}/settings`);
        await page.getByRole("button", { name: "Actions for Hà Nội main" }).click();
        await page.getByRole("menuitem", { name: "Edit price" }).click();

        const dialog = page.getByRole("dialog", { name: "Edit sample size and gift prices" });
        await expect(dialog.getByRole("combobox", { name: "Province" })).toBeDisabled();
        await expect(dialog.getByLabel("Gift price 2")).toHaveValue("50000");
        await expect(dialog.getByLabel("Gift price 4")).toBeDisabled();

        // Emptying a price to type a new one leaves the next ones alone.
        await dialog.getByLabel("Gift price 1").fill("");
        await expect(dialog.getByText("Fill in this price before the next ones")).toBeVisible();
        await expect(dialog.getByRole("button", { name: "Save" })).toBeDisabled();
        await dialog.getByLabel("Gift price 1").fill("120000");
        await dialog.getByLabel("Sample size").fill("150");
        await capture(page, testInfo, "settings-edit-price", { fullPage: false });
        await dialog.getByRole("button", { name: "Save" }).click();
        await expect(page.getByText("Saved main prices for Hà Nội.")).toBeVisible();
        expect(sent).toEqual({ province_id: 1, price_type: "main", sample_size: 150, price: 120000, price_1: 50000, price_2: 0, price_3: 0, price_4: 0, price_5: 0 });

        await page.getByRole("button", { name: "Add price" }).click();
        const add = page.getByRole("dialog");
        await add.getByRole("combobox", { name: "Province" }).click();
        await page.getByRole("option", { name: "Hà Nội" }).click();
        await add.getByRole("combobox", { name: "Price type" }).click();
        await page.getByRole("option", { name: "main" }).click();
        await expect(add.getByText("This province already has prices of this type.", { exact: false })).toBeVisible();
    });

    test("other project pages render", async ({ page }) => {
        for (const [path, heading] of [
            ["parttime-employees", "Interviewers"],
            ["cati-settings", "CATI settings"],
            ["transactions", "Transactions"],
            ["transaction-statistics", "Transaction statistics"],
            ["assignment", "Assignment"],
        ]) {
            await page.goto(`${PROJECT}/${path}`);
            await expect(page.getByRole("heading", { name: heading, level: 1 })).toBeVisible();
        }
    });
});

test.describe("session expiry", () => {
    const EXPIRED_MESSAGE = "Your session has expired. Please sign in again.";
    const setExpiresAt = (page: import("@playwright/test").Page, at: number) =>
        page.addInitScript((value) => localStorage.setItem("authTokenExpiresAt", String(value)), at);

    test("an expired session goes straight to sign-in", async ({ page }) => {
        await signInAs(page, "Admin");
        await setExpiresAt(page, FIXED_NOW.getTime() - 1000);
        await page.goto(PROJECTS);

        await expect(page).toHaveURL(/\/login$/);
        await expect(page.getByText(EXPIRED_MESSAGE)).toBeVisible();
        expect(await page.evaluate(() => localStorage.getItem("authToken"))).toBeNull();
    });

    test("the session ends on time while the page stays open", async ({ page }) => {
        await signInAs(page, "Admin");
        await setExpiresAt(page, FIXED_NOW.getTime() + 1000);
        await page.goto(PROJECTS);
        await expect(page.getByRole("heading", { name: "Projects", level: 1 })).toBeVisible();

        await page.clock.setFixedTime(FIXED_NOW.getTime() + 2000);
        await expect(page).toHaveURL(/\/login$/);
        await expect(page.getByText(EXPIRED_MESSAGE)).toBeVisible();
    });

    test("signing in stores the expiry and coming back to the tab after it ends signs out", async ({ page }) => {
        await page.route(apiPath("/login"), (route) => route.fulfill({
            json: {
                status_code: 200,
                message: "Login successfully",
                token: "fresh-token",
                expires_in: 3600,
                user: { first_name: "Nhan", last_name: "Ho", role: "Admin", must_change_password: false },
            },
        }));
        await page.goto("/login");
        await page.getByLabel("Email").fill("nhan.ho@ipsos.com");
        await page.getByLabel("Password", { exact: true }).fill("secret");
        await page.getByRole("button", { name: "Sign in" }).click();
        await expect(page).toHaveURL(new RegExp(`${PROJECTS}$`));
        expect(await page.evaluate(() => Number(localStorage.getItem("authTokenExpiresAt"))))
            .toBe(FIXED_NOW.getTime() + 3600 * 1000);

        await page.clock.setFixedTime(FIXED_NOW.getTime() + 3601 * 1000);
        await page.evaluate(() => window.dispatchEvent(new Event("focus")));
        await expect(page).toHaveURL(/\/login$/);
        await expect(page.getByText(EXPIRED_MESSAGE)).toBeVisible();
    });
});

test.describe("finance role", () => {
    test("sees finance pages but no admin pages", async ({ page }, testInfo) => {
        await signInAs(page, "Finance", "Thu Vo");
        await page.goto(`${PROJECT}/overview`);
        await expect(page.getByText("Paid out")).toBeVisible();
        await expect(page.getByText("Gifts sent")).toBeHidden();
        await expect(page.getByRole("link", { name: "Accounts" })).toBeHidden();
        await capture(page, testInfo, "project-overview-finance-role");
    });
});

test.describe("phone", () => {
    test.use({ viewport: { width: 390, height: 844 } });

    test("navigation drawer", async ({ page }, testInfo) => {
        await signInAs(page, "Admin");
        await page.goto(PROJECTS);
        await page.getByRole("button", { name: "Open navigation" }).click();
        await expect(page.getByRole("link", { name: "Finance" })).toBeVisible();
        await capture(page, testInfo, "mobile-navigation", { fullPage: false });
    });
});

test.describe("language", () => {
    test("sign-in switches to Vietnamese and keeps the choice", async ({ page }, testInfo) => {
        await page.goto("/login");
        await page.getByRole("button", { name: "Tiếng Việt" }).click();
        await expect(page.getByRole("heading", { name: "Đăng nhập" })).toBeVisible();
        await expect(page.getByRole("textbox", { name: "Mật khẩu" })).toBeVisible();
        await expect(page.locator("html")).toHaveAttribute("lang", "vi");
        await capture(page, testInfo, "login-vi");

        await page.reload();
        await expect(page.getByRole("heading", { name: "Đăng nhập" })).toBeVisible();

        await page.getByRole("button", { name: "English" }).click();
        await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
    });

    test("the account menu switches the app to Vietnamese", async ({ page }, testInfo) => {
        await signInAs(page, "Admin");
        await page.goto(`${PROJECT}/overview`);
        await page.getByRole("button", { name: "Account menu for Nhan Ho" }).click();
        await page.getByRole("menuitem", { name: "Tiếng Việt" }).click();

        const sidebar = page.getByRole("complementary");
        await expect(sidebar.getByRole("link", { name: "Quà tặng" })).toBeVisible();
        await expect(sidebar.getByRole("link", { name: "Tất cả dự án" })).toBeVisible();
        await expect(page.getByRole("heading", { name: "Tổng quan", level: 1 })).toBeVisible();
        await expect(page.getByRole("navigation", { name: "Đường dẫn" }).getByRole("link", { name: "Dự án" })).toBeVisible();
        await capture(page, testInfo, "project-overview-vi");

        await page.goto(PROJECTS);
        await expect(sidebar.getByRole("link", { name: "Tài chính" })).toBeVisible();
        await expect(page.getByText("Đang triển khai").first()).toBeVisible();
        await expect(page.getByText(/Kết thúc sau \d+ ngày/).first()).toBeVisible();

        await page.keyboard.press("Control+k");
        await expect(page.getByPlaceholder("Tìm dự án hoặc đi đến trang…")).toBeVisible();
        await page.keyboard.type("tài chính");
        await expect(page.getByRole("option", { name: "Tài chính" })).toBeVisible();
        await capture(page, testInfo, "command-palette-vi", { fullPage: false });
    });

    test("project pages, Finance and statistics read in Vietnamese", async ({ page }, testInfo) => {
        await signInAs(page, "Admin");
        await page.addInitScript(() => localStorage.setItem("language", "vi"));

        await page.goto(PROJECTS);
        await expect(page.getByRole("heading", { name: "Dự án", level: 1 })).toBeVisible();
        await expect(page.getByRole("button", { name: "Dự án mới" })).toBeVisible();
        await expect(page.getByPlaceholder("Tìm theo tên, mã hoặc Symphony")).toBeVisible();
        await capture(page, testInfo, "projects-vi");

        await page.goto(`${PROJECT}/overview`);
        await expect(page.getByText("Quà đã gửi")).toBeVisible();
        await expect(page.getByText("Thông tin dự án")).toBeVisible();
        await expect(page.getByText("01/10 – 30/11/2026")).toBeVisible();
        await capture(page, testInfo, "project-overview-vi");

        await page.goto(`${PROJECT}/gifts`);
        await expect(page.getByRole("button", { name: "Nhập đáp viên" })).toBeVisible();
        await expect(page.getByRole("tab", { name: /Thất bại/ })).toBeVisible();
        await expect(page.getByText("12 quà gửi lỗi. Lý do ghi dưới từng quà.")).toBeVisible();
        await expect(page.getByText("Số hàng mỗi trang:")).toBeVisible();
        await capture(page, testInfo, "gifts-vi");

        await page.goto("/transaction-manager/transactions");
        await expect(page.getByRole("heading", { name: "Tài chính", level: 1 })).toBeVisible();
        await expect(page.getByText("Số dư thấp")).toBeVisible();
        await expect(page.getByText(/Còn khoảng \d+ tuần theo mức chi 30 ngày qua/).first()).toBeVisible();
        await capture(page, testInfo, "finance-vi");

        await page.getByRole("tab", { name: "Phân tích" }).click();
        await expect(page.getByRole("heading", { name: "Theo PVV" })).toBeVisible();
        await expect(page.getByText("so với 30 ngày trước đó").first()).toBeVisible();
        await expect(page.getByRole("button", { name: /^Trước khi PV kết thúc/ })).toBeVisible();
        await capture(page, testInfo, "finance-analysis-vi");

        // The Excel file keeps its English headers whatever the language.
        const download = page.waitForEvent("download");
        await page.getByRole("button", { name: "Xuất Excel" }).first().click();
        const file = await (await download).path();
        const sheet = XLSX.readFile(file).Sheets["By interviewer"];
        expect(XLSX.utils.sheet_to_json<string[]>(sheet, { header: 1 })[0]).toEqual(
            ["Interviewer ID", "Interviewer", "Interviews", "Gifts", "Gift value", "Median wait (minutes)", "Needs review"]
        );
    });

    test("quotation, settings, interviewers, CATI and accounts read in Vietnamese", async ({ page }, testInfo) => {
        await signInAs(page, "Admin");
        await page.addInitScript(() => localStorage.setItem("language", "vi"));

        await page.goto(`${PROJECT}/quotation`);
        await expect(page.getByText("1 góp ý chờ Researcher phản hồi")).toBeVisible();
        await expect(page.getByRole("tab", { name: "Thông tin chung" })).toBeVisible();
        await expect(page.getByRole("button", { name: "Sao chép link" })).toBeVisible();
        await capture(page, testInfo, "quotation-vi", { fullPage: false });

        await page.goto(`${PROJECT}/settings`);
        await expect(page.getByRole("heading", { name: "Cỡ mẫu và giá quà" })).toBeVisible();
        await page.getByRole("button", { name: "Sửa" }).click();
        await expect(page.getByRole("dialog", { name: "Sửa thông tin dự án" })).toBeVisible();
        await page.keyboard.press("Escape");
        await capture(page, testInfo, "settings-vi");

        await page.goto(`${PROJECT}/parttime-employees`);
        await expect(page.getByPlaceholder("Tìm mã hoặc tên PVV")).toBeVisible();

        await page.goto(`${PROJECT}/cati-settings`);
        await expect(page.getByRole("button", { name: "Nhập lô" }).first()).toBeVisible();

        await page.goto("/account-management/accounts");
        await expect(page.getByRole("heading", { name: "Tài khoản", level: 1 })).toBeVisible();
        await page.getByRole("button", { name: "Thao tác cho nhan.ho@ipsos.com" }).click();
        await page.getByRole("menuitem", { name: "Xem lịch sử" }).click();
        await expect(page.getByRole("dialog", { name: "Lịch sử tài khoản" })).toBeVisible();
        await capture(page, testInfo, "accounts-vi", { fullPage: false });
    });
});
