import axios from "axios";
import { useCallback, useEffect, useRef, useState } from "react";
import * as XLSX from "xlsx";
import { Alert, AlertTitle, Autocomplete, Box, Stack, TextField } from "@mui/material";
import { DeleteOutlineOutlined, EditOutlined } from "@mui/icons-material";
import AddIcon from "@mui/icons-material/Add";
import FileDownloadIcon from "@mui/icons-material/FileDownload";
import FileUploadIcon from "@mui/icons-material/FileUpload";
import { Button } from "@mui/material";
import { ActionState } from "../../components/Table/ReusableTable";
import ResourceTable from "../../components/Table/ResourceTable";
import RowActions from "../../components/Table/RowActions";
import FormDialog from "../../components/Dialogs/FormDialog";
import EmptyState from "../../components/EmptyState";
import { exportFileName, projectScope } from "../../utils/exportFile";
import { formatMoney, formatNumber } from "../../utils/format";
import ConfirmDialog from "../../components/Dialogs/ConfirmDialog";
import { ColumnFormat, DEFAULT_ROWS_PER_PAGE } from "../../config/ColumnConfig";
import { ApiConfig } from "../../config/ApiConfig";
import { useTranslation } from "react-i18next";
import { useToast } from "../../contexts/ToastContext";

interface Province {
    id: number;
    name: string;
}

interface PriceRow {
    province_id: number;
    province_name: string;
    price_type: string;
    sample_size: number;
    price: number;
    price_1: number;
    price_2: number;
    price_3: number;
    price_4: number;
    price_5: number;
}

type PriceImportItem = Omit<PriceRow, "province_name">;

const SAMPLE_TYPES = [
    'main', 'booster', 'non'
];

const PRICE_FIELDS = ["price", "price_1", "price_2", "price_3", "price_4", "price_5"] as const;

type PriceField = typeof PRICE_FIELDS[number];

const AMOUNT_FIELDS = ["sample_size", ...PRICE_FIELDS] as const;

type AmountField = typeof AMOUNT_FIELDS[number];

// Amounts are kept as typed, so a field can be emptied while a new number is entered.
interface PriceForm extends Record<AmountField, string> {
    province: Province | null;
    price_type: string | null;
}

const EMPTY_FORM: PriceForm = {
    province: null, price_type: null, sample_size: "", price: "", price_1: "", price_2: "", price_3: "", price_4: "", price_5: "",
};

const EXCEL_PROVINCE = "Tỉnh thành";
const EXCEL_PRICE_TYPE = "Loại Đơn giá";
const EXCEL_SAMPLE_SIZE = "Sample Size";
const EXCEL_PRICE_HEADERS: Record<PriceField, string> = {
    price: "Đơn giá quà 1",
    price_1: "Đơn giá quà 2",
    price_2: "Đơn giá quà 3",
    price_3: "Đơn giá quà 4",
    price_4: "Đơn giá quà 5",
    price_5: "Đơn giá quà 6",
};
const EXCEL_HEADERS = [EXCEL_PROVINCE, EXCEL_PRICE_TYPE, EXCEL_SAMPLE_SIZE, ...PRICE_FIELDS.map((f) => EXCEL_PRICE_HEADERS[f])];
const EXCEL_REQUIRED_HEADERS = [EXCEL_PROVINCE, EXCEL_PRICE_TYPE, EXCEL_SAMPLE_SIZE, EXCEL_PRICE_HEADERS.price];

const normalizeProvinceName = (name: string) => name.normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();

// Cells may hold numbers or text such as "50.000" / "50,000"; VND amounts have no decimals,
// so separators are dropped. Returns null when the cell is not a non-negative amount.
const parseAmount = (value: unknown): number | null => {
    if (typeof value === "number") {
        return Number.isFinite(value) && value >= 0 ? value : null;
    }

    const text = String(value ?? "").replace(/[\s.,]/g, "");
    if (text === "") return 0;

    return /^\d+$/.test(text) ? Number(text) : null;
};

type Props = {
    projectId: number;
    projectCode?: string;
    canEdit: boolean;
};

const ProvincePricesTable = ({ projectId, projectCode, canEdit }: Props) => {
    const { t } = useTranslation();
    const [rows, setRows] = useState<PriceRow[]>([]);
    const [page, setPage] = useState(0);
    const [rowsPerPage, setRowsPerPage] = useState(DEFAULT_ROWS_PER_PAGE);
    const [provinces, setProvinces] = useState<Province[]>([]);
    const [loading, setLoading] = useState(false);

    const [ form, setForm ] = useState<PriceForm>(EMPTY_FORM);
    // The row being changed; null while a new one is added.
    const [ editingRow, setEditingRow ] = useState<PriceRow | null>(null);
    const { showToast } = useToast();

    const [saving, setSaving] = useState(false);
    const [formError, setFormError] = useState("");
    const [rowToDelete, setRowToDelete] = useState<PriceRow | null>(null);
    const [actionState, setActionState] = useState<ActionState>({
        type: 'idle',
        loading: false,
        error: false,
        message: ""
    });

    const [ formOpen, setFormOpen ] = useState<boolean>(false);

    const [importing, setImporting] = useState(false);
    const [importErrors, setImportErrors] = useState<string[]>([]);
    const fileInputRef = useRef<HTMLInputElement>(null);

    const token = localStorage.getItem("authToken");
    const headers = { Authorization: `Bearer ${token}` };

    const fetchPrices = useCallback(async () => {
        setLoading(true);
        try {
            const url = ApiConfig.project.getProjectPrices.replace("{projectId}", projectId.toString());
            const res = await axios.get(url, { headers });
            setRows(res.data.data ?? []);
        } catch (e) {
            console.error(e);
        } finally {
            setLoading(false);
        }
    }, [projectId]);

    useEffect(() => {
        fetchPrices();
        axios.get(ApiConfig.administrative.getProvinces, { headers })
            .then(res => setProvinces(res.data.data ?? []))
            .catch(console.error);
    }, [fetchPrices]);

    const columns: ColumnFormat[] = [
        { label: t("settings.prices.columns.province"), name: "province_name", type: "string", flex: 2 },
        { label: t("settings.prices.columns.sampleSize"), name: "sample_size", type: "number", flex: 1, renderCell: (row: PriceRow) => formatNumber(row.sample_size) },
        { label: t("settings.prices.columns.priceType"), name: "price_type", type: "string", flex: 1 },
        // Numbered like the form and the Excel file.
        ...PRICE_FIELDS.map((field, index): ColumnFormat => ({
            label: t("settings.prices.giftPriceN", { n: index + 1 }),
            name: field,
            type: "number",
            flex: 1,
            renderCell: (row: PriceRow) => formatNumber(row[field]),
        })),
        ...(canEdit ? [{
            label: "",
            name: "actions",
            type: "menu" as const,
            align: "right" as const,
            width: 56,
            renderAction: (row: PriceRow) => (
                <RowActions
                    menuLabel={t("settings.prices.actionsFor", { province: row.province_name, type: row.price_type })}
                    items={[
                        { label: t("settings.prices.edit"), icon: EditOutlined, onClick: () => openForm(row) },
                        { label: t("settings.prices.delete"), icon: DeleteOutlineOutlined, tone: "danger", onClick: () => setRowToDelete(row) },
                    ]}
                />
            ),
        }] : []),
    ];

    const openForm = (row: PriceRow | null) => {
        const asText = (amount: number) => (Number(amount) > 0 ? String(Number(amount)) : "");

        setEditingRow(row);
        setForm(row ? {
            province: { id: row.province_id, name: row.province_name },
            price_type: row.price_type,
            ...(Object.fromEntries(AMOUNT_FIELDS.map((field) => [field, asText(row[field])])) as Record<AmountField, string>),
        } : EMPTY_FORM);
        setFormError("");
        setFormOpen(true);
    };

    const amountOf = (field: AmountField) => Number(form[field]) || 0;

    // Respondents get price 1, 2, 3... by level, so a level may not be skipped.
    const isSkipped = (field: PriceField) =>
        amountOf(field) === 0 && PRICE_FIELDS.slice(PRICE_FIELDS.indexOf(field) + 1).some((later) => amountOf(later) > 0);

    // Saving over an existing price would replace it without showing what it was.
    const alreadyListed = !editingRow && rows.some((row) => row.province_id === form.province?.id && row.price_type === form.price_type);

    const isFormValid =
        Boolean(form.province && form.price_type) && !alreadyListed &&
        Number.isInteger(amountOf("sample_size")) && amountOf("sample_size") > 0 && amountOf("price") > 0 &&
        PRICE_FIELDS.every((field) => amountOf(field) >= 0 && !isSkipped(field));

    const getErrorMessage = (error: unknown): string => {
        if (axios.isAxiosError(error)) {
            return error.response?.data?.message ?? error.message;
        }

        return t("settings.prices.genericError");
    }

    const handleSavePrice = async () => {
        setSaving(true);
        setFormError("");

        try {
            const url = ApiConfig.project.upsertProjectPrice.replace("{projectId}", projectId.toString());

            await axios.put(url, {
                province_id: form.province?.id,
                price_type: form.price_type,
                ...Object.fromEntries(AMOUNT_FIELDS.map((field) => [field, amountOf(field)])),
            }, { headers });

            setFormOpen(false);
            showToast(t("settings.prices.saved", { province: form.province?.name, type: form.price_type }));
            await fetchPrices();
        } catch (e) {
            setFormError(getErrorMessage(e));
        } finally {
            setSaving(false);
        }
    };

    const handleExport = () => {
        const sheetRows = rows.map((row) => [
            row.province_name,
            row.price_type,
            row.sample_size,
            ...PRICE_FIELDS.map((f) => row[f]),
        ]);

        const worksheet = XLSX.utils.aoa_to_sheet([EXCEL_HEADERS, ...sheetRows]);
        const workbook = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(workbook, worksheet, "Province Prices");
        XLSX.writeFile(workbook, exportFileName("gift_prices", { scope: projectScope({ id: projectId, internal_code: projectCode }) }));
    };

    const parseImportRows = (sheetRows: unknown[][]): { items: PriceImportItem[]; errors: string[] } => {
        const [headerRow = [], ...dataRows] = sheetRows;
        const headers = headerRow.map((h) => String(h).trim());

        const missingHeaders = EXCEL_REQUIRED_HEADERS.filter((h) => !headers.includes(h));
        if (missingHeaders.length > 0) {
            return { items: [], errors: [t("settings.prices.import.missingColumns", { columns: missingHeaders.join(", ") })] };
        }

        const provinceByName = new Map(provinces.map((p) => [normalizeProvinceName(p.name), p]));
        const seenRows = new Map<string, number>();
        const items: PriceImportItem[] = [];
        const errors: string[] = [];

        dataRows.forEach((cells, index) => {
            const excelRow = index + 2;
            const cell = (header: string) => {
                const columnIndex = headers.indexOf(header);
                return columnIndex >= 0 ? cells[columnIndex] : "";
            };

            if (cells.every((c) => String(c ?? "").trim() === "")) return;

            const rowErrors: string[] = [];

            const provinceName = String(cell(EXCEL_PROVINCE) ?? "").trim();
            const province = provinceByName.get(normalizeProvinceName(provinceName));
            if (!province) {
                rowErrors.push(provinceName ? t("settings.prices.import.provinceNotFound", { name: provinceName }) : t("settings.prices.import.provinceMissing"));
            }

            const priceType = String(cell(EXCEL_PRICE_TYPE) ?? "").trim().toLowerCase();
            if (!SAMPLE_TYPES.includes(priceType)) {
                rowErrors.push(t("settings.prices.import.priceType", { types: SAMPLE_TYPES.join(", ") }));
            }

            const sampleSize = parseAmount(cell(EXCEL_SAMPLE_SIZE));
            if (sampleSize === null || !Number.isInteger(sampleSize) || sampleSize <= 0) {
                rowErrors.push(t("settings.prices.import.sampleSize"));
            }

            const prices = {} as Record<PriceField, number>;
            PRICE_FIELDS.forEach((field, fieldIndex) => {
                const amount = parseAmount(cell(EXCEL_PRICE_HEADERS[field]));

                if (amount === null) {
                    rowErrors.push(t("settings.prices.import.invalid", { column: EXCEL_PRICE_HEADERS[field] }));
                    prices[field] = 0;
                    return;
                }

                prices[field] = amount;

                if (field === "price" && amount === 0) {
                    rowErrors.push(t("settings.prices.import.mustBePositive", { column: EXCEL_PRICE_HEADERS.price }));
                }

                const previousField = PRICE_FIELDS[fieldIndex - 1];
                if (previousField && amount > 0 && prices[previousField] === 0) {
                    rowErrors.push(t("settings.prices.import.fillBefore", { previous: EXCEL_PRICE_HEADERS[previousField], column: EXCEL_PRICE_HEADERS[field] }));
                }
            });

            if (province && SAMPLE_TYPES.includes(priceType)) {
                const key = `${province.id}|${priceType}`;
                const firstRow = seenRows.get(key);

                if (firstRow !== undefined) {
                    rowErrors.push(t("settings.prices.import.duplicate", { row: firstRow }));
                } else {
                    seenRows.set(key, excelRow);
                }
            }

            if (rowErrors.length > 0 || !province || sampleSize === null) {
                errors.push(t("settings.prices.import.row", { row: excelRow, errors: rowErrors.join("; ") }));
                return;
            }

            items.push({
                province_id: province.id,
                price_type: priceType,
                sample_size: sampleSize,
                ...prices,
            });
        });

        if (items.length === 0 && errors.length === 0) {
            errors.push(t("settings.prices.import.noData"));
        }

        return { items, errors };
    };

    const handleImportFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0];
        if (!file) return;

        setImporting(true);

        try {
            const workbook = XLSX.read(await file.arrayBuffer());
            const worksheet = workbook.Sheets[workbook.SheetNames[0]];
            const sheetRows = XLSX.utils.sheet_to_json<unknown[]>(worksheet, { header: 1, defval: "", blankrows: false });

            const { items, errors } = parseImportRows(sheetRows);
            if (errors.length > 0) {
                setImportErrors(errors);
                return;
            }

            const url = ApiConfig.project.importProjectPrices.replace("{projectId}", projectId.toString());
            const res = await axios.post(url, { prices: items }, { headers });

            setActionState({ type: 'import', loading: false, error: false, message: res.data.message });
            await fetchPrices();
        } catch (e) {
            const validationErrors: Record<string, string[]> | undefined =
                axios.isAxiosError(e) ? e.response?.data?.errors : undefined;

            setImportErrors(validationErrors ? Object.values(validationErrors).flat() : [getErrorMessage(e)]);
        } finally {
            setImporting(false);
            event.target.value = "";
        }
    };

    const handleConfirmDelete = async () => {
        if (!rowToDelete) return;

        const row = rowToDelete;
        setRowToDelete(null);

        try {
            const url = ApiConfig.project.deleteProjectPrice.replace("{projectId}", projectId.toString());
            const res = await axios.delete(url, { headers, data: { province_id: row.province_id, price_type: row.price_type } });

            setActionState({ type: 'delete', loading: false, error: false, message: res.data.message });
            await fetchPrices();
        } catch (e) {
            setActionState({ type: 'delete', loading: false, error: true, message: getErrorMessage(e) });
        }
    };

    // All prices arrive in one response, so the table pages through them locally.
    const lastPage = Math.max(0, Math.ceil(rows.length / rowsPerPage) - 1);
    const currentPage = Math.min(page, lastPage);
    const pagedRows = rows.slice(currentPage * rowsPerPage, (currentPage + 1) * rowsPerPage);

    return (
        <Box>
            <ResourceTable
                columns={columns}
                data={pagedRows}
                actionStatus={{ ...actionState, loading }}
                total={rows.length}
                page={currentPage}
                rowsPerPage={rowsPerPage}
                onPageChange={(_event, newPage) => setPage(newPage)}
                onRowsPerPageChange={(event) => {
                    setRowsPerPage(parseInt(event.target.value, 10));
                    setPage(0);
                }}
                banner={importErrors.length > 0 && (
                    <Alert severity="error" onClose={() => setImportErrors([])}>
                        <AlertTitle>{t("settings.prices.import.failedTitle")}</AlertTitle>
                        {t("settings.prices.import.failedHint")}
                        <Box component="ul" sx={{ m: 0, mt: 0.5, pl: 2.5 }}>
                            {importErrors.map((error, index) => (
                                <li key={index}>{error}</li>
                            ))}
                        </Box>
                    </Alert>
                )}
                emptyState={
                    <EmptyState
                        title={t("settings.prices.empty.title")}
                        description={canEdit ? t("settings.prices.empty.canEdit") : t("settings.prices.empty.readOnly")}
                    />
                }
                toolbarActions={
                    <>
                        {canEdit && (
                            <Button
                                variant="outlined"
                                color="inherit"
                                startIcon={<AddIcon />}
                                onClick={() => openForm(null)}
                            >
                                {t("settings.prices.add")}
                            </Button>
                        )}
                        {canEdit && (
                            <Button
                                variant="outlined"
                                color="inherit"
                                startIcon={<FileUploadIcon />}
                                disabled={importing}
                                onClick={() => fileInputRef.current?.click()}
                            >
                                {importing ? t("settings.prices.importing") : t("settings.prices.importButton")}
                            </Button>
                        )}
                        <Button
                            variant="outlined"
                            color="inherit"
                            startIcon={<FileDownloadIcon />}
                            onClick={handleExport}
                        >
                            {t("settings.prices.export")}
                        </Button>
                        <input
                            type="file"
                            accept=".xlsx,.xls"
                            ref={fileInputRef}
                            style={{ display: "none" }}
                            onChange={handleImportFile}
                        />
                    </>
                }
            />
            <FormDialog
                open={formOpen}
                title={t(editingRow ? "settings.prices.editTitle" : "settings.prices.addTitle")}
                description={t(editingRow ? "settings.prices.editDescription" : "settings.prices.addDescription")}
                error={formError || (alreadyListed ? t("settings.prices.alreadyListed") : null)}
                onClose={() => setFormOpen(false)}
                onSubmit={handleSavePrice}
                submitText={t(editingRow ? "common.actions.save" : "settings.prices.add")}
                submitDisabled={!isFormValid}
                loading={saving}
                maxWidth="xs"
            >
                <Stack spacing={2}>
                    <Autocomplete
                        size="small"
                        options={provinces}
                        value={form.province}
                        disabled={Boolean(editingRow)}
                        getOptionLabel={(option) => option.name}
                        isOptionEqualToValue={(option, value) => option.id === value.id}
                        onChange={(_event, province) => setForm((current) => ({ ...current, province }))}
                        fullWidth
                        renderInput={(params) => <TextField {...params} label={t("settings.prices.columns.province")} />}
                    />
                    <Autocomplete
                        size="small"
                        options={SAMPLE_TYPES}
                        value={form.price_type}
                        disabled={Boolean(editingRow)}
                        onChange={(_event, priceType) => setForm((current) => ({ ...current, price_type: priceType }))}
                        fullWidth
                        renderInput={(params) => <TextField {...params} label={t("settings.prices.columns.priceType")} />}
                    />
                    <TextField
                        size="small"
                        label={t("settings.prices.columns.sampleSize")}
                        type="number"
                        value={form.sample_size}
                        onChange={(event) => setForm((current) => ({ ...current, sample_size: event.target.value }))}
                        fullWidth
                        slotProps={{ htmlInput: { min: 1, step: 1 } }}
                    />
                    {PRICE_FIELDS.map((field, index) => {
                        const amount = amountOf(field);
                        const skipped = isSkipped(field);

                        return (
                            <TextField
                                key={field}
                                size="small"
                                label={t("settings.prices.giftPriceN", { n: index + 1 })}
                                type="number"
                                // The next level opens once the one before it is filled in.
                                disabled={index > 0 && amount === 0 && !skipped && amountOf(PRICE_FIELDS[index - 1]) === 0}
                                value={form[field]}
                                onChange={(event) => setForm((current) => ({ ...current, [field]: event.target.value }))}
                                error={skipped}
                                helperText={skipped
                                    ? t("settings.prices.skipped")
                                    : amount > 0 && [formatMoney(amount), form.price_type && t("settings.prices.level", { level: index === 0 ? form.price_type : `${form.price_type}_${index}` })].filter(Boolean).join(" · ")}
                                fullWidth
                                slotProps={{ htmlInput: { min: 0, step: 1000 } }}
                            />
                        );
                    })}
                </Stack>
            </FormDialog>

            <ConfirmDialog
                open={rowToDelete !== null}
                onClose={() => setRowToDelete(null)}
                onConfirm={handleConfirmDelete}
                title={t("settings.prices.deleteTitle")}
                tone="danger"
                confirmText={t("settings.prices.deleteConfirm")}
                
                message={rowToDelete ? t("settings.prices.deleteMessage", { type: rowToDelete.price_type, province: rowToDelete.province_name }) : ""}
            />
        </Box>
    );
};

export default ProvincePricesTable;
