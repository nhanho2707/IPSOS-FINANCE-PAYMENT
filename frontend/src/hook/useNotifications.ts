import { useCallback, useEffect, useRef, useState } from "react";
import axios from "axios";
import { ApiConfig } from "../config/ApiConfig";
import { ActionState } from "../components/Table/ReusableTable";
import i18n from "../i18n/i18n";

export interface AppNotification {
    id: number;
    type: string;
    // English fallback for types this version of the page does not know.
    message: string;
    data: {
        actor?: string;
        version?: number;
        internal_code?: string;
        project_name?: string;
        section?: string;
        note?: string;
        count?: number;
        // Null when the limit of a day was reached.
        minutes?: number | null;
    } | null;
    url: string | null;
    read_at: string | null;
    created_at: string | null;
}

interface NotificationPage {
    data: AppNotification[];
    meta: { current_page: number; last_page: number; unread: number };
}

const POLL_INTERVAL = 60_000;

const config = () => ({ headers: { "Authorization": `Bearer ${localStorage.getItem("authToken")}` } });

// The number of unread notifications, kept up to date while the tab is visible, and the list once it is asked for.
export function useNotifications(active: boolean) {
    const [ unread, setUnread ] = useState(0);
    const [ notifications, setNotifications ] = useState<AppNotification[]>([]);
    const [ page, setPage ] = useState({ current: 0, last: 0 });
    const [ actionState, setActionState ] = useState<ActionState>({ type: "idle", loading: false, error: false, message: "" });
    // A count that was asked for before something was marked as read is out of date when it arrives.
    const revision = useRef(0);

    const fetchUnread = useCallback(async () => {
        const asked = revision.current;
        try {
            const response = await axios.get<{ count: number }>(ApiConfig.account.countUnRead, config());
            if (asked === revision.current) setUnread(response.data.count);
        } catch {
            // The badge keeps its last number; the next check is a minute away.
        }
    }, []);

    const fetchNotifications = useCallback(async (pageNumber = 1) => {
        setActionState({ type: "fetch", loading: true, error: false, message: "" });
        try {
            const response = await axios.get<NotificationPage>(ApiConfig.account.viewNotifications, { ...config(), params: { page: pageNumber } });
            const { data, meta } = response.data;
            // New ones arriving in between push old ones onto the next page, where they would show twice.
            setNotifications((current) => (pageNumber === 1 ? data : [...current, ...data.filter((item) => !current.some((known) => known.id === item.id))]));
            setPage({ current: meta.current_page, last: meta.last_page });
            setUnread(meta.unread);
            setActionState({ type: "fetch", loading: false, error: false, message: "" });
        } catch {
            setActionState({ type: "fetch", loading: false, error: true, message: i18n.t("nav.notifications.loadFailed") });
        }
    }, []);

    const markAs = useCallback(async (url: string, isRead: (item: AppNotification) => boolean) => {
        revision.current += 1;
        const now = new Date().toISOString();
        setNotifications((current) => current.map((item) => (isRead(item) && !item.read_at ? { ...item, read_at: now } : item)));
        const response = await axios.put<{ count: number }>(url, null, config());
        setUnread(response.data.count);
    }, []);

    const markRead = useCallback(async (id: number) => {
        setUnread((current) => Math.max(0, current - 1));
        await markAs(ApiConfig.account.readNotification.replace("{id}", id.toString()), (item) => item.id === id);
    }, [markAs]);

    const markAllRead = useCallback(async () => {
        await markAs(ApiConfig.account.readAllNotifications, () => true);
    }, [markAs]);

    useEffect(() => {
        if (!active) {
            setUnread(0);
            setNotifications([]);
            return;
        }

        const check = () => {
            if (document.visibilityState === "visible") fetchUnread();
        };

        check();
        const timer = window.setInterval(check, POLL_INTERVAL);
        document.addEventListener("visibilitychange", check);
        return () => {
            window.clearInterval(timer);
            document.removeEventListener("visibilitychange", check);
        };
    }, [active, fetchUnread]);

    return { unread, notifications, hasMore: page.current < page.last, nextPage: page.current + 1, actionState, fetchNotifications, markRead, markAllRead };
}
