import React, { useEffect, useRef, useState } from "react";
import { Box, Button, MenuItem, TextField } from "@mui/material";
import { useTranslation } from "react-i18next";
import FormDialog from "../Dialogs/FormDialog";
import { DeliveryMethod, GiftForm, OfflineProjectRespondentData } from "../../config/OfflineProjectRespondentFieldsConfig";
import { formatMoney, formatPhone } from "../../utils/format";

// The same limits as in the backend (ProjectRespondent::GIFT_AMOUNT_*).
const AMOUNT_STEP = 10_000;
const AMOUNT_MAX = 5_000_000;

const DELIVERY_METHODS: DeliveryMethod[] = ["sms", "qr", "email"];

const EMPTY: GiftForm = { phone_number: "", gift_amount: "", channel: "gotit", delivery_method: "sms", email: "", note: "" };

const phoneDigits = (value: string) => value.replace(/[\s.-]/g, "");
const isPhone = (value: string) => /^0\d{9,10}$/.test(phoneDigits(value));
const isAmount = (value: string) => Number(value) >= AMOUNT_STEP && Number(value) <= AMOUNT_MAX && Number(value) % AMOUNT_STEP === 0;
const isEmail = (value: string) => /^\S+@\S+\.\S+$/.test(value.trim());

interface GiftRespondentDialogProps {
    open: boolean;
    // The respondent being changed; null to add one.
    respondent: OfflineProjectRespondentData | null;
    // Off, no gift can be sent as a QR code; one that was meant to be is offered as SMS.
    qrEnabled: boolean;
    // Throws an Error with the message to show when nothing was saved.
    onSave: (gift: GiftForm) => Promise<void>;
    onClose: () => void;
}

const GiftRespondentDialog: React.FC<GiftRespondentDialogProps> = ({ open, respondent, qrEnabled, onSave, onClose }) => {
    const { t } = useTranslation();
    const [ form, setForm ] = useState<GiftForm>(EMPTY);
    const [ error, setError ] = useState<string | null>(null);
    const [ saving, setSaving ] = useState(false);
    const [ showProblems, setShowProblems ] = useState(false);
    const phoneRef = useRef<HTMLInputElement>(null);

    useEffect(() => {
        if (!open) return;
        setError(null);
        setShowProblems(false);
        setForm(respondent ? {
            phone_number: respondent.phone_number,
            gift_amount: String(Number(respondent.price_level) || ""),
            channel: respondent.channel === "vinnet" ? "vinnet" : "gotit",
            delivery_method: respondent.delivery_method && (qrEnabled || respondent.delivery_method !== "qr") ? respondent.delivery_method : "sms",
            email: respondent.email ?? "",
            note: respondent.note ?? "",
        } : EMPTY);
    }, [open, respondent, qrEnabled]);

    const change = (values: Partial<GiftForm>) => {
        setForm((current) => ({ ...current, ...values }));
        setError(null);
    };

    const needsEmail = form.delivery_method === "email";
    const problems = {
        phone_number: isPhone(form.phone_number) ? null : t("gifts.importErrors.PHONE_NUMBER_INVALID"),
        gift_amount: isAmount(form.gift_amount) ? null : t("gifts.importErrors.GIFT_AMOUNT_INVALID"),
        email: !needsEmail || isEmail(form.email) ? null : t(form.email.trim() ? "gifts.importErrors.EMAIL_INVALID" : "gifts.importErrors.EMAIL_REQUIRED"),
    };
    // A field is marked once it was filled in or a save was tried, not while the form is still empty.
    const problemOf = (field: keyof typeof problems) => (showProblems || form[field] !== "" ? problems[field] : null);

    const save = async (addAnother: boolean) => {
        if (Object.values(problems).some(Boolean)) {
            setShowProblems(true);
            return;
        }

        setSaving(true);
        setError(null);
        try {
            await onSave({ ...form, phone_number: phoneDigits(form.phone_number), email: needsEmail ? form.email.trim() : "", note: form.note.trim() });
            if (!addAnother) {
                onClose();
                return;
            }
            // The next person usually gets the same gift.
            setForm((current) => ({ ...current, phone_number: "", email: "" }));
            setShowProblems(false);
            phoneRef.current?.focus();
        } catch (reason) {
            setError(reason instanceof Error ? reason.message : String(reason));
        } finally {
            setSaving(false);
        }
    };

    return (
        <FormDialog
            open={open}
            title={respondent ? t("gifts.form.editTitle", { id: respondent.respondent_id }) : t("gifts.form.addTitle")}
            description={t(respondent ? "gifts.form.editDescription" : "gifts.form.addDescription")}
            error={error}
            submitText={t(respondent ? "common.actions.save" : "gifts.form.add")}
            extraAction={!respondent && (
                <Button color="primary" disabled={saving} onClick={() => save(true)}>{t("gifts.form.addAnother")}</Button>
            )}
            loading={saving}
            maxWidth="xs"
            onClose={onClose}
            onSubmit={() => save(false)}
        >
            <Box sx={{ display: "flex", flexDirection: "column", gap: 2 }}>
                <TextField
                    autoFocus
                    inputRef={phoneRef}
                    size="small"
                    fullWidth
                    label={t("gifts.form.phone")}
                    value={form.phone_number}
                    error={Boolean(problemOf("phone_number"))}
                    helperText={problemOf("phone_number") ?? (form.phone_number ? formatPhone(phoneDigits(form.phone_number)) : " ")}
                    onChange={(event) => change({ phone_number: event.target.value })}
                    slotProps={{ htmlInput: { inputMode: "tel", maxLength: 15 } }}
                />
                <TextField
                    size="small"
                    fullWidth
                    type="number"
                    label={t("gifts.form.amount")}
                    value={form.gift_amount}
                    error={Boolean(problemOf("gift_amount"))}
                    helperText={problemOf("gift_amount") ?? (form.gift_amount ? formatMoney(form.gift_amount) : " ")}
                    onChange={(event) => change({ gift_amount: event.target.value })}
                    slotProps={{ htmlInput: { min: AMOUNT_STEP, max: AMOUNT_MAX, step: AMOUNT_STEP } }}
                />
                <Box sx={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 2 }}>
                    <TextField
                        select
                        size="small"
                        label={t("gifts.columns.channel")}
                        value={form.channel}
                        // Vinnet has card codes and no link, so there is nothing to put in a QR code.
                        onChange={(event) => change(event.target.value === "vinnet"
                            ? { channel: "vinnet", delivery_method: form.delivery_method === "qr" ? "sms" : form.delivery_method }
                            : { channel: "gotit" })}
                    >
                        <MenuItem value="gotit">GotIt</MenuItem>
                        <MenuItem value="vinnet">Vinnet</MenuItem>
                    </TextField>
                    <TextField
                        select
                        size="small"
                        label={t("gifts.form.delivery")}
                        value={form.delivery_method}
                        onChange={(event) => change({ delivery_method: DELIVERY_METHODS.find((method) => method === event.target.value) ?? "sms" })}
                    >
                        {DELIVERY_METHODS.filter((method) => qrEnabled || method !== "qr").map((method) => (
                            <MenuItem key={method} value={method} disabled={method === "qr" && form.channel === "vinnet"}>{t(`gifts.form.methods.${method}`)}</MenuItem>
                        ))}
                    </TextField>
                </Box>
                {needsEmail && (
                    <TextField
                        size="small"
                        fullWidth
                        type="email"
                        label={t("gifts.form.email")}
                        value={form.email}
                        error={Boolean(problemOf("email"))}
                        helperText={problemOf("email")}
                        onChange={(event) => change({ email: event.target.value })}
                    />
                )}
                <TextField
                    size="small"
                    fullWidth
                    label={t("gifts.form.note")}
                    placeholder={t("gifts.form.notePlaceholder")}
                    value={form.note}
                    onChange={(event) => change({ note: event.target.value })}
                    slotProps={{ htmlInput: { maxLength: 255 } }}
                />
            </Box>
        </FormDialog>
    );
};

export default GiftRespondentDialog;
