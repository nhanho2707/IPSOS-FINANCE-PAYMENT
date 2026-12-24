import { Page } from "@playwright/test";
import { apiPath, capture, expect, signInAs, test } from "./support/test";
import { notificationPage, notifications } from "./support/mockNotifications";

const PROJECT = "/project-management/projects/1";
const dialog = (page: Page) => page.getByRole("dialog", { name: "Notifications" });
const bell = (page: Page) => page.getByRole("button", { name: /^Notifications/ });

// Keeps what was read, as the API does.
async function serveNotifications(page: Page) {
    let items = notifications;
    const read = (isRead: (id: number) => boolean) => { items = items.map((item) => (isRead(item.id) ? { ...item, read_at: "2026-11-02T02:00:00Z" } : item)); };
    const unread = () => items.filter((item) => !item.read_at).length;

    await page.route((url) => url.pathname.startsWith("/api/notifications"), async (route) => {
        const path = new URL(route.request().url()).pathname;
        const id = path.match(/\/(\d+)\/read$/)?.[1];
        if (id) read((item) => item === Number(id));
        if (path.endsWith("/read-all")) read(() => true);
        await route.fulfill({ json: path.endsWith("/notifications") ? notificationPage(items) : { count: unread() } });
    });

    return { add: () => { items = [{ ...notifications[2], id: 6, read_at: null, created_at: "2026-11-02T02:00:00Z" }, ...items]; } };
}

test("a notification opens the version it is about and is read from then on", async ({ page }, testInfo) => {
    await serveNotifications(page);
    await signInAs(page, "Researcher", "Quang Le");
    await page.goto("/project-management/projects");

    await expect(bell(page)).toHaveAccessibleName("Notifications, 2 unread");
    await bell(page).click();
    const first = dialog(page).getByRole("listitem").first();
    await expect(first).toContainText("Huong Pham gave feedback on Khu vực thực hiện (quotation version 3)");
    await expect(first).toContainText("12 minutes ago · VN2604 · VINAMILK_BHT_Q4");
    await expect(dialog(page)).toContainText("Quang Le answered 3 comments on quotation version 3");
    await expect(dialog(page).getByRole("listitem").last()).toContainText("Quotation v1 submitted for VN2604");
    await capture(page, testInfo, "notifications", { fullPage: false });

    await first.getByRole("button").click();
    await expect(page).toHaveURL(/\/projects\/1\/quotation\?version=3$/);
    await expect(page.getByRole("combobox", { name: "Version" })).toHaveText("Version 3");
    await expect(bell(page)).toHaveAccessibleName("Notifications, 1 unread");

    // From the quotation page itself: the other version is opened.
    await bell(page).click();
    await dialog(page).getByText("Thu Vo").click();
    await expect(page.getByRole("combobox", { name: "Version" })).toHaveText("Version 1");
});

test("all are marked as read and new ones show up on their own", async ({ page }) => {
    const server = await serveNotifications(page);
    await signInAs(page, "Admin");
    await page.goto(`${PROJECT}/overview`);
    await bell(page).click();
    await dialog(page).getByRole("button", { name: "Mark all as read" }).click();
    await expect(dialog(page).getByRole("button", { name: "Mark all as read" })).toBeHidden();
    await expect(dialog(page).getByText("Unread")).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(bell(page)).toHaveAccessibleName("Notifications");

    server.add();
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await expect(bell(page)).toHaveAccessibleName("Notifications, 1 unread");
});

test("older notifications are added below", async ({ page }) => {
    await page.route(apiPath("/notifications"), (route) => {
        const second = new URL(route.request().url()).searchParams.get("page") === "2";
        return route.fulfill({ json: notificationPage(second ? notifications.slice(2) : notifications.slice(0, 3), second ? 2 : 1, 2) });
    });
    await signInAs(page, "Admin");
    await page.goto(`${PROJECT}/overview`);
    await bell(page).click();
    await expect(dialog(page).getByRole("listitem")).toHaveCount(3);
    await dialog(page).getByRole("button", { name: "Show older" }).click();
    await expect(dialog(page).getByRole("listitem")).toHaveCount(5);
    await expect(dialog(page).getByRole("button", { name: "Show older" })).toBeHidden();
});

test("unsaved changes are kept unless the user leaves for the notification", async ({ page }) => {
    await signInAs(page, "Researcher", "Quang Le");
    await page.goto(`${PROJECT}/quotation?version=2`);
    await page.getByRole("button", { name: "Edit", exact: true }).click();
    await page.getByLabel("Số Pitch").fill("123");

    const leave = page.getByRole("dialog", { name: "Leave without saving?" });
    await bell(page).click();
    await dialog(page).getByText("Huong Pham").click();
    await leave.getByRole("button", { name: "Stay on this page" }).click();
    await expect(page.getByLabel("Số Pitch")).toHaveValue("123");

    await bell(page).click();
    await dialog(page).getByText("Huong Pham").click();
    await leave.getByRole("button", { name: "Leave" }).click();
    await expect(page.getByRole("combobox", { name: "Version" })).toHaveText("Version 3");
});

test("on a phone the bell is in the top bar, in Vietnamese", async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.addInitScript(() => localStorage.setItem("language", "vi"));
    await signInAs(page, "Admin");
    await page.goto(`${PROJECT}/overview`);
    await page.getByRole("button", { name: "Thông báo, 2 chưa đọc" }).click();
    const panel = page.getByRole("dialog", { name: "Thông báo" });
    await expect(panel).toContainText("Huong Pham đã góp ý nhóm Khu vực thực hiện (báo giá phiên bản 3)");
    await expect(panel).toContainText("12 phút trước");
    await capture(page, testInfo, "notifications-phone-vi", { fullPage: false });
});
