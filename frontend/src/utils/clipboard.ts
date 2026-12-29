// navigator.clipboard only exists on https and localhost, and the app may be opened on a plain http address.
export const copyText = async (text: string): Promise<void> => {
    if (navigator.clipboard) return navigator.clipboard.writeText(text);

    const area = document.createElement("textarea");
    area.value = text;
    area.readOnly = true;
    Object.assign(area.style, { position: "fixed", opacity: "0" });
    // Inside the open dialog, which would otherwise take the focus and the selection back.
    (document.activeElement?.closest("[role='dialog']") ?? document.body).appendChild(area);
    area.select();
    const copied = document.execCommand("copy");
    area.remove();

    if (!copied) throw new Error("The browser did not copy the text.");
};
