import React, { useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Badge, Box, Button, ButtonBase, IconButton, List, ListItem, ListItemButton, Popover, Skeleton, Tooltip, Typography } from "@mui/material";
import { NotificationsNoneOutlined } from "@mui/icons-material";
import { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { useNotificationContext } from "../../contexts/NotificationContext";
import { useToast } from "../../contexts/ToastContext";
import { AppNotification } from "../../hook/useNotifications";
import { formatDateTime, formatTimeAgo } from "../../utils/format";
import { visuallyHidden } from "../../utils/visuallyHidden";
import EmptyState from "../EmptyState";
import { StatusDot } from "../StatusChip";

interface NotificationBellProps {
    // "sidebar" is a row like the account menu, "header" the icon in the mobile top bar.
    placement: "sidebar" | "header";
    collapsed?: boolean;
}

const describe = (t: TFunction, { type, data }: AppNotification): string | null => {
    const version = data?.version ?? 0;
    const count = data?.count ?? 1;
    const section = data?.section ?? "";

    switch (type) {
        case "quotation_submitted": return t("nav.notifications.types.submitted", { version });
        case "quotation_fm_confirmed": return t("nav.notifications.types.fmConfirmed", { version });
        case "quotation_approved": return t("nav.notifications.types.approved", { version });
        case "quotation_withdrawn": return t("nav.notifications.types.withdrawn", { version });
        case "quotation_deleted": return t("nav.notifications.types.deleted", { version });
        case "quotation_feedback_added":
            return count > 1 ? t("nav.notifications.types.feedbackMany", { version, count }) : t("nav.notifications.types.feedback", { version, section });
        case "quotation_feedback_answered":
            return count > 1 ? t("nav.notifications.types.answerMany", { version, count }) : t("nav.notifications.types.answer", { version, section });
        case "voucher_qr_limit":
            return data?.minutes ? t("nav.notifications.types.voucherQrMinutes", { count, minutes: data.minutes }) : t("nav.notifications.types.voucherQrDay", { count });
        default: return null;
    }
};

const NotificationItem: React.FC<{ notification: AppNotification; onOpen: () => void }> = ({ notification, onOpen }) => {
    const { t } = useTranslation();
    const { data, read_at, created_at, message } = notification;
    // Rows from before the details were stored only have their English text.
    const text = data ? describe(t, notification) : null;

    return (
        <ListItem disablePadding>
            <ListItemButton onClick={onOpen} sx={{ alignItems: "flex-start", gap: 1.25, px: 2, py: 1.25 }}>
                <Box sx={{ width: 8, pt: 0.5, flexShrink: 0 }}>
                    {!read_at && <StatusDot tone="brand" />}
                </Box>
                <Box sx={{ minWidth: 0, flex: 1 }}>
                    <Typography variant="body2" sx={{ fontWeight: read_at ? 400 : 500, overflowWrap: "anywhere" }}>
                        {!read_at && <Box component="span" sx={visuallyHidden}>{t("nav.notifications.unread")}: </Box>}
                        {text ? <>{data?.actor && <strong>{data.actor}</strong>} {text}</> : message}
                    </Typography>
                    {text && data?.note && (
                        <Typography variant="body2" noWrap sx={{ color: "text.secondary" }}>“{data.note}”</Typography>
                    )}
                    <Typography variant="caption" component="div" noWrap sx={{ color: "text.secondary" }} title={formatDateTime(created_at)}>
                        {[formatTimeAgo(created_at), text && data?.internal_code, text && data?.project_name].filter(Boolean).join(" · ")}
                    </Typography>
                </Box>
            </ListItemButton>
        </ListItem>
    );
};

const NotificationBell: React.FC<NotificationBellProps> = ({ placement, collapsed = false }) => {
    const { t } = useTranslation();
    const navigate = useNavigate();
    const { showToast } = useToast();
    const { unread, notifications, hasMore, nextPage, actionState, fetchNotifications, markRead, markAllRead } = useNotificationContext();
    const [ anchorEl, setAnchorEl ] = useState<HTMLElement | null>(null);
    const paperRef = useRef<HTMLDivElement>(null);
    const open = Boolean(anchorEl);
    const inHeader = placement === "header";
    const label = unread > 0 ? t("nav.notifications.labelUnread", { count: unread }) : t("nav.notifications.title");

    const handleOpen = (event: React.MouseEvent<HTMLElement>) => {
        setAnchorEl(event.currentTarget);
        fetchNotifications();
    };

    const openNotification = ({ id, read_at, url }: AppNotification) => {
        setAnchorEl(null);
        // Opening it matters more than the tick: if this fails it simply stays unread.
        if (!read_at) markRead(id).catch(() => undefined);
        if (url?.startsWith("/") && !url.startsWith("//")) navigate(url);
    };

    const readAll = () => {
        // The button goes away with the last unread one; without this the keyboard would be left outside the panel.
        paperRef.current?.focus();
        markAllRead().catch(() => {
            showToast(t("nav.notifications.readFailed"), "error");
            fetchNotifications();
        });
    };

    const icon = (
        <Badge badgeContent={unread} max={99} color="error" variant={collapsed ? "dot" : "standard"}>
            <NotificationsNoneOutlined sx={{ fontSize: inHeader ? 24 : 20 }} />
        </Badge>
    );
    const triggerProps = { onClick: handleOpen, "aria-label": label, "aria-haspopup": "dialog" as const, "aria-expanded": open };

    return (
        <>
            {inHeader ? <IconButton {...triggerProps}>{icon}</IconButton> : (
                <Tooltip title={collapsed ? label : ""} placement="right">
                    <ButtonBase
                        {...triggerProps}
                        sx={{
                            width: "100%", height: 36, display: "flex", alignItems: "center", justifyContent: collapsed ? "center" : "flex-start",
                            gap: 1.5, px: collapsed ? 0 : 1.25, mb: 0.5, borderRadius: 1, color: "text.secondary", "&:hover": { bgcolor: "action.hover" },
                        }}
                    >
                        {collapsed ? icon : (
                            <>
                                <NotificationsNoneOutlined sx={{ fontSize: 20 }} />
                                <Typography variant="body2" sx={{ color: "text.primary" }}>{t("nav.notifications.title")}</Typography>
                                <Badge badgeContent={unread} max={99} color="error" sx={{ ml: "auto", mr: 1.25 }} />
                            </>
                        )}
                    </ButtonBase>
                </Tooltip>
            )}

            <Popover
                open={open}
                anchorEl={anchorEl}
                onClose={() => setAnchorEl(null)}
                anchorOrigin={{ vertical: "bottom", horizontal: "right" }}
                transformOrigin={inHeader ? { vertical: "top", horizontal: "right" } : { vertical: "bottom", horizontal: "left" }}
                slotProps={{ paper: {
                    ref: paperRef,
                    role: "dialog",
                    tabIndex: -1,
                    "aria-label": t("nav.notifications.title"),
                    sx: { width: 400, maxWidth: "calc(100vw - 32px)", maxHeight: "min(560px, calc(100vh - 32px))", display: "flex", flexDirection: "column", ml: inHeader ? 0 : 1 },
                } }}
            >
                <Box sx={{ display: "flex", alignItems: "center", px: 2, py: 1.25, minHeight: 52, borderBottom: 1, borderColor: "divider" }}>
                    <Typography variant="h3" component="h2">{t("nav.notifications.title")}</Typography>
                    {unread > 0 && <Button size="small" onClick={readAll} sx={{ ml: "auto" }}>{t("nav.notifications.readAll")}</Button>}
                </Box>
                <Box sx={{ overflowY: "auto" }} aria-busy={actionState.loading}>
                    {actionState.error ? (
                        <EmptyState dense title={actionState.message ?? ""} action={<Button variant="outlined" color="inherit" onClick={() => fetchNotifications()}>{t("common.actions.retry")}</Button>} />
                    ) : notifications.length === 0 && actionState.loading ? (
                        <Box sx={{ p: 2, display: "flex", flexDirection: "column", gap: 1 }}>
                            {[0, 1, 2].map((row) => <Skeleton key={row} variant="rounded" height={48} />)}
                        </Box>
                    ) : notifications.length === 0 ? (
                        <EmptyState dense icon={NotificationsNoneOutlined} title={t("nav.notifications.none")} description={t("nav.notifications.noneHint")} />
                    ) : (
                        <>
                            <List disablePadding>
                                {notifications.map((item) => <NotificationItem key={item.id} notification={item} onOpen={() => openNotification(item)} />)}
                            </List>
                            {hasMore && (
                                <Box sx={{ p: 1, textAlign: "center" }}>
                                    <Button size="small" color="inherit" loading={actionState.loading} onClick={() => fetchNotifications(nextPage)}>{t("nav.notifications.older")}</Button>
                                </Box>
                            )}
                        </>
                    )}
                </Box>
            </Popover>
        </>
    );
};

export default NotificationBell;
