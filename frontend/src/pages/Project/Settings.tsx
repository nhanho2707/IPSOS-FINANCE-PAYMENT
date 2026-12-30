import axios from "axios";
import React, { useState } from "react";
import { useProjectContext } from "../../hook/useProjectContext";
import { Box, Button, Paper, Stack, TextField, Typography } from "@mui/material";
import SecretTextBox from "../../components/SecretTextBox";
import FormDialog from "../../components/Dialogs/FormDialog";
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import { useAuth } from "../../contexts/AuthContext";
import { useToast } from "../../contexts/ToastContext";
import { hasRole, ROLE_ACCESS } from "../../config/RoleConfig";
import { ApiConfig } from "../../config/ApiConfig";
import ProvincePricesTable from "./ProvincePricesTable";
import { useTranslation } from "react-i18next";

interface SettingsData {
    internal_code: string;
    project_name: string;
    symphony: string;
}

const InfoRow: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
    <>
        <Typography component="dt" variant="body2" sx={{ color: "text.secondary" }}>{label}</Typography>
        <Typography component="dd" variant="body2" sx={{ m: 0, minWidth: 0, overflowWrap: "anywhere" }}>{children || "—"}</Typography>
    </>
);

const Settings = () => {
    const { projectId, project: selectedProject, refreshProject } = useProjectContext();
    const { showToast } = useToast();
    const { t } = useTranslation();

    const { user } = useAuth();
    const canEdit = hasRole(user?.role, ROLE_ACCESS.projectEditInfo);

    const [ editOpen, setEditOpen ] = useState(false);
    const [ formData, setFormData ] = useState<SettingsData>({ internal_code: '', project_name: '', symphony: '' });
    const [ saving, setSaving ] = useState(false);
    const [ saveError, setSaveError ] = useState<string | null>(null);

    const openEdit = () => {
        setFormData({
            internal_code: selectedProject?.internal_code ?? '',
            project_name: selectedProject?.project_name ?? '',
            symphony: selectedProject?.symphony ?? '',
        });
        setSaveError(null);
        setEditOpen(true);
    };

    const handleSave = async () => {
        setSaving(true);
        setSaveError(null);
        try {
            const token = localStorage.getItem('authToken');
            const url = ApiConfig.project.updateProjectInfo.replace('{projectId}', projectId.toString());
            await axios.put(url, formData, {
                headers: { Authorization: `Bearer ${token}` },
            });
            setEditOpen(false);
            showToast(t("settings.saved"));
            await refreshProject();
        } catch (error) {
            const message = axios.isAxiosError(error) ? error.response?.data?.message : undefined;
            setSaveError(message || t("settings.notSaved"));
        } finally {
            setSaving(false);
        }
    };

    const update = (field: keyof SettingsData) => (event: React.ChangeEvent<HTMLInputElement>) =>
        setFormData(prev => ({ ...prev, [field]: event.target.value }));

    return (
        <Box sx={{ display: "flex", flexDirection: "column", gap: 3 }}>
            <Paper
                elevation={0}
                sx={{
                    border: "1px solid",
                    borderColor: "divider",
                    borderRadius: "12px",
                    overflow: "hidden",
                    backgroundColor: "background.paper",
                }}
            >
                <Box
                    sx={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: 2,
                        px: 2.5,
                        py: 1.5,
                        borderBottom: 1,
                        borderColor: "divider",
                    }}
                >
                    <Typography variant="h2" component="h2">
                        {t("settings.info")}
                    </Typography>
                    {canEdit && (
                        <Button variant="outlined" color="inherit" size="small" startIcon={<EditOutlinedIcon />} onClick={openEdit} disabled={!selectedProject}>
                            {t("settings.edit")}
                        </Button>
                    )}
                </Box>

                <Box sx={{ p: 2.5 }}>
                    <Box
                        component="dl"
                        sx={{ m: 0, mb: 2.5, display: "grid", gridTemplateColumns: { xs: "1fr", sm: "160px 1fr" }, columnGap: 2, rowGap: 1.25 }}
                    >
                        <InfoRow label={t("settings.name")}>{selectedProject?.project_name}</InfoRow>
                        <InfoRow label={t("settings.internalCode")}>{selectedProject?.internal_code}</InfoRow>
                        <InfoRow label={t("settings.symphony")}>{selectedProject?.symphony}</InfoRow>
                    </Box>
                    <Box sx={{ maxWidth: 560 }}>
                        <SecretTextBox label={t("settings.token")} value={selectedProject?.remember_token || ""} />
                    </Box>
                </Box>
            </Paper>

            <Box component="section" aria-labelledby="province-prices-title">
                <Typography id="province-prices-title" variant="h2" sx={{ mb: 0.5 }}>
                    {t("settings.pricesTitle")}
                </Typography>
                <Typography variant="body2" sx={{ color: "text.secondary", mb: 1.5 }}>
                    {t("settings.pricesDescription")}
                </Typography>
                <ProvincePricesTable projectId={projectId} projectCode={selectedProject?.internal_code} canEdit={canEdit} />
            </Box>

            <FormDialog
                open={editOpen}
                title={t("settings.editTitle")}
                error={saveError}
                onClose={() => setEditOpen(false)}
                onSubmit={handleSave}
                submitDisabled={!formData.project_name.trim()}
                loading={saving}
            >
                <Stack spacing={2}>
                    <TextField autoFocus required size="small" label={t("settings.name")} value={formData.project_name} onChange={update("project_name")} helperText={t("settings.nameHint")} />
                    <TextField size="small" label={t("settings.internalCode")} value={formData.internal_code} onChange={update("internal_code")} helperText={t("settings.internalCodeHint")} />
                    <TextField size="small" label={t("settings.symphony")} value={formData.symphony} onChange={update("symphony")} />
                </Stack>
            </FormDialog>
        </Box>
    );
};

export default Settings;
