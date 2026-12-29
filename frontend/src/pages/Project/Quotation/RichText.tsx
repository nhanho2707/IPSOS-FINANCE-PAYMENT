import React from "react";
import { Box, Link } from "@mui/material";

const INLINE_TAGS: Record<string, string> = { STRONG: "strong", B: "strong", EM: "em", I: "em", U: "u", S: "s" };
const BLOCK_TAGS = ["P", "DIV", "BLOCKQUOTE", "H1", "H2", "H3", "H4", "H5", "H6"];

const isWebLink = (href: string) => /^(https?:|mailto:)/i.test(href);

// Builds React elements from the few tags the editor writes. Anything else is reduced to its text, so markup
// saved by another user never runs here.
const toElements = (nodes: NodeListOf<ChildNode> | ChildNode[]): React.ReactNode[] =>
    [...nodes].map((node, index) => {
        if (node.nodeType === Node.TEXT_NODE) return node.textContent;
        if (!(node instanceof HTMLElement) || ["SCRIPT", "STYLE"].includes(node.tagName)) return null;

        const children = toElements(node.childNodes);
        const inline = INLINE_TAGS[node.tagName];

        if (inline) return React.createElement(inline, { key: index }, ...children);
        if (node.tagName === "BR") return <br key={index} />;
        if (node.tagName === "OL" || node.tagName === "UL") {
            return React.createElement(node.tagName.toLowerCase(), { key: index }, ...children);
        }
        if (node.tagName === "LI") return <li key={index}>{children}</li>;
        if (node.tagName === "A" && isWebLink(node.getAttribute("href") ?? "")) {
            return <Link key={index} href={node.getAttribute("href") ?? ""} target="_blank" rel="noopener noreferrer">{children}</Link>;
        }
        if (BLOCK_TAGS.includes(node.tagName)) return <p key={index}>{children}</p>;
        return <React.Fragment key={index}>{children}</React.Fragment>;
    });

const RichText: React.FC<{ html: string }> = ({ html }) => (
    <Box sx={{ whiteSpace: "pre-line", overflowWrap: "anywhere", "& p, & ul, & ol": { m: 0 }, "& p + p, & p + ul, & p + ol": { mt: 0.75 }, "& ul, & ol": { pl: 2.5 } }}>
        {toElements(new DOMParser().parseFromString(html, "text/html").body.childNodes)}
    </Box>
);

export default RichText;
