import { Page } from "@playwright/test";
import { apiPath, capture, expect, Role, signInAs, test } from "./support/test";
import { projects } from "./support/mockApi";
import { versions } from "./support/mockQuotation";
import schema from "./fixtures/quotation_schema.json";

const PROJECT = "/project-management/projects/1";
const [submitted, draft] = versions;

type Version = typeof submitted;
type SavedData = Record<string, Record<string, unknown>>;

// Serves these versions and answers every step on them the way the API does; returns what was sent.
async function serveVersions(page: Page, initial: Partial<Version>[]) {
    let current = initial.map((version) => ({ ...submitted, ...version }));
    const sent: { step: string; body: Record<string, unknown> }[] = [];

    await page.route((url) => /\/quotation(\/|$)/.test(url.pathname) && url.pathname.startsWith("/api/"), async (route) => {
        const url = new URL(route.request().url());
        const [ , id, step ] = url.pathname.match(/\/quotation\/(\d+)\/([a-z-]+)$/) ?? [];
        if (url.pathname.endsWith("/quotation/versions")) return route.fulfill({ json: { project: projects[0], versions: current } });
        if (!step) return route.fallback();

        const body = route.request().postDataJSON() ?? {};
        sent.push({ step, body });
        const source = current.find((version) => version.id === Number(id)) ?? current[0];

        if (step === "clone") {
            const copy = { ...source, id: 9, version: 4, status: "draft", feedbacks: {}, created_by_me: true, submitted_at: null };
            current = [copy, ...current];
            return route.fulfill({ json: { data: copy } });
        }

        const changes: Record<string, Partial<Version>> = {
            update: { quotation_data: body.data },
            submit: { status: "submitted" },
            withdraw: { status: "draft" },
            feedback: { feedbacks: { ...source.feedbacks, [body.section]: [{ id: 50, type: "feedback", content: body.content, user_id: 1, user_name: "Huong Pham", created_at: "2026-11-02T02:00:00Z" }] } },
            "feedback-response": { feedbacks: { ...source.feedbacks, [body.section]: [{ id: 51, type: "response", status: body.status, content: body.content, user_id: 1, user_name: "Quang Le", created_at: "2026-11-02T02:00:00Z" }] } },
        } as Record<string, Partial<Version>>;
        const next = { ...source, ...changes[step] };
        current = current.map((version) => (version.id === next.id ? next : version));
        return route.fulfill({ json: { quotation: next, data: next } });
    });

    return sent;
}

const open = async (page: Page, role: Role, name = "Nhan Ho") => {
    await signInAs(page, role, name);
    await page.goto(`${PROJECT}/quotation`);
};

const section = (page: Page, name: string) => page.getByRole("region", { name, exact: true });

test("a submitted quotation reads as a document and compares with an earlier version", async ({ page, context }, testInfo) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await open(page, "Admin");
    await expect(page.getByText("1 feedback thread waiting for an answer")).toBeVisible();
    await expect(section(page, "Khu vực thực hiện")).toContainText("Total: Sample Size Main 400 · Sample Size Booster 80");
    await expect(section(page, "Mục tiêu").getByRole("listitem")).toHaveCount(2);
    await expect(section(page, "Yêu cầu về QC")).not.toContainText("Sampling");
    await capture(page, testInfo, "quotation");

    await page.getByRole("button", { name: "Show empty fields" }).click();
    await expect(section(page, "Yêu cầu về QC")).toContainText("Sampling");
    await page.getByRole("button", { name: "Hide empty fields" }).click();

    await page.getByLabel("Compare with").click();
    await page.getByRole("option", { name: "Version 1" }).click();
    await expect(section(page, "Khu vực thực hiện").getByRole("deletion")).toHaveText(["150"]);
    await expect(section(page, "Khu vực thực hiện").getByRole("row", { name: /Đà Nẵng/ })).toContainText("New row");
    await expect(section(page, "Thông tin dự án")).not.toContainText("Changed since");
    await capture(page, testInfo, "quotation-compare");

    await page.getByRole("button", { name: "Copy link" }).click();
    await expect(page.getByText("Link to version 3 copied.")).toBeVisible();
});

test("a draft is filled in, saved and submitted", async ({ page }, testInfo) => {
    const sent = await serveVersions(page, [draft]);
    await open(page, "Researcher", "Quang Le");

    await expect(page.getByRole("button", { name: "Submit for review" })).toBeDisabled();
    await expect(page.getByText("3 required fields are empty")).toBeVisible();

    await page.getByRole("button", { name: "Edit", exact: true }).click();
    const information = section(page, "Thông tin dự án");
    await expect(information).toContainText("1 required field empty");
    await capture(page, testInfo, "quotation-edit");

    await information.getByLabel("Số Pitch").fill("26060002");
    await information.getByLabel("Tên Dự án").fill("vinamilk bht");
    await expect(information.getByLabel("Tên Dự án")).toHaveValue(/^VINAMILK/);
    await section(page, "Mục tiêu").locator(".ql-editor").click();
    await page.keyboard.type("Đo nhận biết");
    await section(page, "Phương pháp nghiên cứu").getByRole("radio", { name: "iField" }).check();

    await page.getByRole("button", { name: /^Đối tượng đáp viên/ }).click();
    const audiences = section(page, "Đối tượng đáp viên");
    await audiences.getByRole("button", { name: "Add row" }).click();
    await audiences.getByLabel("Đối tượng, row 1").fill("Nữ 18-35");
    await expect(audiences).toContainText("3 required fields empty");
    await audiences.getByRole("button", { name: "Remove row 1" }).click();
    await audiences.getByRole("button", { name: "Add row" }).click();

    await expect(page.getByRole("status").filter({ hasText: "You have unsaved changes" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Submit for review" })).toBeDisabled();
    await page.getByRole("button", { name: "Save draft" }).click();
    await expect(page.getByText(/^Saved at \d\d:00$/)).toBeVisible();

    const saved = sent[0].body.data as SavedData;
    expect(saved.project_information.pitch_number).toBe("26060002");
    expect(saved.target_group.project_objectives).toBe("<p>Đo nhận biết</p>");
    expect(saved.target_audiences).toEqual([]);

    await page.getByRole("button", { name: "Submit for review" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Submit" }).click();
    await expect(page.getByText("Version 2 was submitted.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Save draft" })).toBeHidden();
    expect(sent.map(({ step }) => step)).toEqual(["update", "submit"]);
});

test("a save that fails keeps what was typed", async ({ page, consoleErrors }) => {
    await serveVersions(page, [draft]);
    await page.route(apiPath(`${PROJECT}/quotation/2/update`), (route) => route.fulfill({ status: 422, json: { message: "The form could not be saved." } }));
    await open(page, "Researcher");
    await page.getByRole("button", { name: "Edit", exact: true }).click();
    await page.getByLabel("Số Pitch").fill("123");
    await page.getByRole("button", { name: "Save draft" }).click();
    await expect(page.getByRole("region", { name: "Save changes" }).getByRole("status")).toHaveText("The form could not be saved.");
    // The browser logs every refused request; this one is expected.
    consoleErrors.length = 0;
    await expect(page.getByLabel("Số Pitch")).toHaveValue("123");
    await expect(page.getByRole("button", { name: "Save draft" })).toBeEnabled();
});

test("leaving with unsaved changes asks first", async ({ page }) => {
    await serveVersions(page, [draft]);
    await open(page, "Researcher");
    await page.getByRole("button", { name: "Edit", exact: true }).click();

    // Typing something and removing it again is not a change.
    await page.getByLabel("Số Pitch").fill("1");
    await page.getByLabel("Số Pitch").fill("");
    await expect(page.getByRole("status").filter({ hasText: "No changes yet" })).toBeVisible();

    await page.getByLabel("Số Pitch").fill("123");
    await expect(page.getByRole("combobox", { name: "Version" })).toBeDisabled();
    await page.getByRole("link", { name: "Overview" }).first().click();
    const dialog = page.getByRole("dialog", { name: "Leave without saving?" });
    await dialog.getByRole("button", { name: "Stay on this page" }).click();
    await expect(page.getByLabel("Số Pitch")).toHaveValue("123");

    await page.getByRole("link", { name: "Overview" }).first().click();
    await dialog.getByRole("button", { name: "Leave" }).click();
    await expect(page).not.toHaveURL(/quotation/);
});

test("changing the project type asks and loads the form of that type", async ({ page }) => {
    await serveVersions(page, [draft]);
    await open(page, "Researcher");
    await page.getByRole("button", { name: "Edit", exact: true }).click();
    const request = page.waitForRequest((sent) => sent.url().includes("quotation-template?project_type=HUT"));

    await page.getByRole("combobox", { name: "Loại hình dự án" }).click();
    await page.getByRole("option", { name: "HUT" }).click();
    await page.getByRole("button", { name: "Change to HUT" }).click();
    await request;
    await expect(page.getByRole("combobox", { name: "Loại hình dự án" })).toHaveValue("HUT");

    await expect(page.getByRole("combobox", { name: "Nhóm sản phẩm" })).toBeDisabled();
    await page.getByRole("combobox", { name: "Ngành hàng" }).click();
    await page.getByRole("option", { name: "Food & Beverage" }).click();
    await page.getByRole("combobox", { name: "Nhóm sản phẩm" }).click();
    await expect(page.getByRole("option")).toHaveText(["Dairy", "Beer"]);
});

test("a project without a type asks for it before showing the form", async ({ page }, testInfo) => {
    const sent = await serveVersions(page, [{ ...draft, quotation_data: { project_name: "F2F_TEST_2024", project_types: [] } } as Partial<Version>]);
    await page.route((url) => url.pathname.endsWith("/quotation-template") && !url.searchParams.has("project_type"), (route) => route.fulfill({ json: schema.map((field) => ({ ...field, hidden: true })) }));
    await open(page, "Researcher", "Quang Le");

    await expect(page.getByText("What type of project is this?")).toBeVisible();
    await expect(page.getByRole("button", { name: "Submit for review" })).toBeDisabled();
    await capture(page, testInfo, "quotation-choose-type", { fullPage: false });

    await page.getByRole("button", { name: "F2F", exact: true }).click();
    await expect(page.getByLabel("Tên Dự án")).toHaveValue("F2F_TEST_2024");
    await page.getByRole("button", { name: "Save draft" }).click();
    await expect(page.getByText(/^Saved at/)).toBeVisible();
    expect((sent[0].body.data as SavedData).fieldwork_design.project_types).toEqual(["F2F"]);
});

test("a new version is copied and opened for editing", async ({ page }) => {
    const sent = await serveVersions(page, [submitted]);
    await open(page, "Researcher", "Quang Le");
    await page.getByRole("button", { name: "More quotation actions" }).click();
    await page.getByRole("menuitem", { name: "Create new version" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Create" }).click();
    await expect(page.getByLabel("Tên Dự án")).toHaveValue("VINAMILK BRAND HEALTH TRACKING Q4");
    await expect(page.getByRole("status").filter({ hasText: "No changes yet" })).toBeVisible();
    expect(sent.map(({ step }) => step)).toEqual(["clone"]);
});

test("the researcher answers feedback and reads the history", async ({ page }, testInfo) => {
    const sent = await serveVersions(page, [submitted]);
    await open(page, "Researcher", "Quang Le");
    await expect(page.getByText("but the project")).toHaveCount(0);

    const thread = page.getByRole("article", { name: "Khu vực thực hiện" });
    await expect(page.getByRole("article")).toHaveCount(1);
    await thread.getByLabel("Answer").fill("Đã giãn thêm 1 tuần.");
    await thread.getByRole("button", { name: "Mark as resolved" }).click();
    await expect(thread).toContainText("Đã giãn thêm 1 tuần.");
    await expect(page.getByRole("article")).toHaveCount(2);
    expect(sent[0]).toEqual({ step: "feedback-response", body: { section: "implementation_area", status: "resolved", content: "Đã giãn thêm 1 tuần." } });

    await page.getByRole("tab", { name: "History" }).click();
    await expect(page.getByText("Huong Pham gave feedback on Khu vực thực hiện (version 3)")).toBeVisible();
    await expect(page.getByText("“Bổ sung Đà Nẵng”")).toBeVisible();
    await expect(page.getByText("Nhan Ho changed the internal code in version 3 from 2026-0412 to VN2604 in the project settings")).toBeVisible();
    await expect(page.getByText("Nhan Ho changed the project name in version 3 from VINAMILK_BHT to Vinamilk Brand Health Tracking Q4 in the project settings")).toBeVisible();
    await capture(page, testInfo, "quotation-history", { fullPage: false });
});

test("a version with another code or name than the project says so until it is approved", async ({ page }, testInfo) => {
    const quotation_data = { ...submitted.quotation_data, project_information: { project_name: "VINAMILK_BHT_Q4", internal_code: "2026-0412" } };
    await serveVersions(page, [{ quotation_data }, { id: 1, version: 1, status: "approved", quotation_data }]);
    await open(page, "Researcher");

    const warning = page.getByText("This version has internal code 2026-0412, but the project has VN2604.");
    await expect(warning).toBeVisible();
    await expect(page.getByText("This version has project name VINAMILK_BHT_Q4, but the project is called Vinamilk Brand Health Tracking Q4.")).toBeVisible();
    await capture(page, testInfo, "quotation-other-code", { fullPage: false });
    await page.goto(`${PROJECT}/quotation?version=1`);
    await expect(section(page, "Thông tin dự án")).toBeVisible();
    await expect(warning).toHaveCount(0);
});

test("the Field Manager writes feedback for a section and confirms once it is answered", async ({ page }) => {
    const sent = await serveVersions(page, [draft, submitted]);
    await open(page, "Field Manager", "Huong Pham");

    // The version waiting for a review opens, not the newest draft.
    await expect(page.getByRole("combobox", { name: "Version" })).toHaveText("Version 3");
    await expect(page.getByRole("button", { name: "Confirm FM review" })).toBeDisabled();
    await expect(page.getByRole("button", { name: "Edit", exact: true })).toHaveCount(0);

    await page.getByRole("button", { name: "Feedback on Quota", exact: true }).click();
    await page.getByLabel("New feedback").fill("Quota theo tuổi hay giới tính?");
    await page.getByRole("button", { name: "Send feedback" }).click();
    await expect(page.getByRole("article", { name: "Quota" })).toContainText("Quota theo tuổi hay giới tính?");
    expect(sent[0]).toEqual({ step: "feedback", body: { section: "quota_control", content: "Quota theo tuổi hay giới tính?" } });
});

test("the creator cannot approve and approved operations are locked", async ({ page }, testInfo) => {
    const approve = page.getByRole("button", { name: "Approve", exact: true });
    await serveVersions(page, [{ status: "fm_confirmed", created_by_me: true }]);
    await open(page, "Admin");
    await expect(approve).toBeDisabled();
    await expect(page.getByText("You created this version, so someone else has to approve it.")).toBeVisible();

    await serveVersions(page, [{ status: "fm_confirmed" }]);
    await page.reload();
    await expect(approve).toBeEnabled();

    await signInAs(page, "Field Manager", "Huong Pham");
    await serveVersions(page, [submitted]);
    await page.goto(`${PROJECT}/quotation`);
    await page.getByRole("tab", { name: "Operations" }).click();
    await page.getByRole("spinbutton").first().fill("12");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByText(/Fill in these targets/)).toBeVisible();
    await capture(page, testInfo, "quotation-operations");

    await serveVersions(page, [{ status: "approved", operations_locked: true }]);
    await page.reload();
    await page.getByRole("tab", { name: "Operations" }).click();
    await expect(page.getByText(/This version is approved/)).toBeVisible();
    await expect(page.getByRole("spinbutton")).toHaveCount(0);
});

test("on a phone the contents become a list and feedback opens in a drawer", async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await open(page, "Admin");
    await page.getByLabel("Go to section").click();
    await page.getByRole("option", { name: /Khu vực thực hiện/ }).click();
    await expect(section(page, "Khu vực thực hiện")).toBeInViewport();
    await capture(page, testInfo, "quotation-phone");

    await page.getByRole("button", { name: "1 open feedback" }).click();
    await expect(page.getByRole("dialog", { name: "Feedback and history" })).toContainText("Đà Nẵng 90 mẫu");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await capture(page, testInfo, "quotation-phone-feedback", { fullPage: false });
});
