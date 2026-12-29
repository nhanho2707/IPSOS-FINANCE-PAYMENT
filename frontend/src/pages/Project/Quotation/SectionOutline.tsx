import React, { useEffect, useState } from "react";
import { Box, LinearProgress, List, ListItemButton, MenuItem, TextField, Typography } from "@mui/material";
import { visuallyHidden } from "../../../utils/visuallyHidden";
import { useTranslation } from "react-i18next";
import { StatusDot } from "../../../components/StatusChip";
import { StatusTone } from "../../../config/ThemeConfig";
import { sectionAnchor } from "./quotationSchema";

export interface OutlineItem {
    name: string;
    label: string;
    tone: StatusTone;
    // What the dot means, for screen readers.
    status: string;
    badge?: string;
}

interface SectionOutlineProps {
    items: OutlineItem[];
    summary: string;
    progress?: number;
    legend: { tone: StatusTone; label: string }[];
    onSelect: (section: string) => void;
}

// The section at the top of the screen while the page scrolls.
const useVisibleSection = (names: string[]): string | undefined => {
    const [ visible, setVisible ] = useState<string>();
    const key = names.join();

    useEffect(() => {
        const onScreen = new Set<string>();
        const observer = new IntersectionObserver((entries) => {
            entries.forEach((entry) => (entry.isIntersecting ? onScreen.add(entry.target.id) : onScreen.delete(entry.target.id)));
            const first = names.find((name) => onScreen.has(sectionAnchor(name)));
            if (first) setVisible(first);
        }, { rootMargin: "-80px 0px -60% 0px" });

        names.forEach((name) => {
            const element = document.getElementById(sectionAnchor(name));
            if (element) observer.observe(element);
        });
        return () => observer.disconnect();
    }, [key]);

    return visible;
};

const SectionOutline: React.FC<SectionOutlineProps> = ({ items, summary, progress, legend, onSelect }) => {
    const { t } = useTranslation();
    const visible = useVisibleSection(items.map((item) => item.name));

    return (
        <>
            <TextField
                select
                fullWidth
                size="small"
                label={t("quotation.outline.goTo")}
                value=""
                onChange={(event) => onSelect(event.target.value)}
                sx={{ display: { xs: "flex", md: "none" } }}
                helperText={summary}
            >
                {items.map((item) => (
                    <MenuItem key={item.name} value={item.name} sx={{ gap: 1 }}>
                        <StatusDot tone={item.tone} />
                        {item.label}
                        {item.badge && <Typography variant="caption" sx={{ ml: "auto", color: "text.secondary" }}>{item.badge}</Typography>}
                    </MenuItem>
                ))}
            </TextField>

            <Box
                component="nav"
                aria-label={t("quotation.outline.label")}
                sx={{ display: { xs: "none", md: "block" }, position: "sticky", top: 16, maxHeight: "calc(100vh - 32px)", overflowY: "auto" }}
            >
                <Typography variant="caption" component="p" sx={{ color: "text.secondary", px: 1, mb: 0.75 }}>{summary}</Typography>
                {progress !== undefined && <LinearProgress variant="determinate" value={progress} aria-label={summary} sx={{ mx: 1, mb: 1, borderRadius: 1 }} />}
                <List dense disablePadding>
                    {items.map((item) => {
                        const current = item.name === visible;
                        return (
                            <ListItemButton
                                key={item.name}
                                component="a"
                                href={`#${sectionAnchor(item.name)}`}
                                selected={current}
                                aria-current={current ? "location" : undefined}
                                onClick={(event: React.MouseEvent) => {
                                    event.preventDefault();
                                    onSelect(item.name);
                                }}
                                sx={{ gap: 1, px: 1, py: 0.75, borderRadius: "8px", typography: "body2", fontWeight: current ? 600 : 400 }}
                            >
                                <StatusDot tone={item.tone} />
                                <Box component="span" sx={visuallyHidden}>{item.status}: </Box>
                                <Box component="span" sx={{ flex: 1, minWidth: 0 }}>{item.label}</Box>
                                {item.badge && <Typography variant="caption" sx={{ color: "text.secondary", whiteSpace: "nowrap" }}>{item.badge}</Typography>}
                            </ListItemButton>
                        );
                    })}
                </List>
                <Box aria-hidden sx={{ mt: 1.5, px: 1, pt: 1.5, borderTop: 1, borderColor: "divider", display: "flex", flexDirection: "column", gap: 0.5 }}>
                    {legend.map(({ tone, label }) => (
                        <Typography key={label} variant="caption" sx={{ display: "flex", alignItems: "center", gap: 1, color: "text.secondary" }}>
                            <StatusDot tone={tone} />
                            {label}
                        </Typography>
                    ))}
                </Box>
            </Box>
        </>
    );
};

export default SectionOutline;
