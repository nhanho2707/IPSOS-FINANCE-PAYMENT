// A project with three quotation versions: v3 waits for the Field Manager, v2 is a draft, v1 was approved.
const person = (name: string) => ({ id: name.length, name, email: `${name.toLowerCase().replace(" ", ".")}@ipsos.com` });

const area = (province: string, audience: string, main: number, booster: number | null) => ({
    provinces: { value: 1, label: province }, area: { value: 1, label: "Urban" }, target_audience: { value: audience, label: audience },
    sample_size_main: main, sample_size_booster: booster,
});

const information = {
    iquote_link: "https://nwb.ipsos.com/iquote/#/quote/26060001", pitch_number: "26060001", internal_code: "VN2604",
    project_name: "VINAMILK BRAND HEALTH TRACKING Q4", client_name: "Vinamilk", bu_research_team: ["550101 – BHT VN"],
};

const USERS = "Người dùng sữa tươi";
const LAPSED = "Người đã ngừng dùng";

const firstVersion = {
    project_information: information,
    target_group: { project_objectives: "<p>Theo dõi sức khoẻ thương hiệu hằng quý.</p>", industry: ["Food & Beverage"], category: ["Dairy"], subcategory: [{ value: 1, label: "Fresh milk", parent: 1 }] },
    fieldwork_design: { project_types: ["F2F"], interview_methods: [{ value: 1, label: "CAPI" }], platform: "iField" },
    sampling_questionnaire_design: [{ sample_types: { value: 1, label: "Main" }, interview_length_minutes: 25, open_question_count: 3 }],
    target_audiences: [{ target_audience: USERS, gender: { value: 3, label: "Nam/Nữ" }, age_group: "18-45", comment: "Uống ít nhất 3 lần mỗi tuần" }],
    implementation_area: [area("Hà Nội", USERS, 150, null), area("Hồ Chí Minh", USERS, 150, null)],
    quota_control: { type_of_quota_controls: ["Parallel Fixed Quota"], quota_description: [{ value: 1, label: "Gender" }, { value: 2, label: "Age Group" }] },
};

const latestVersion = {
    ...firstVersion,
    target_group: {
        ...firstVersion.target_group,
        project_objectives: "<p>Theo dõi sức khoẻ thương hiệu hằng quý, gồm:</p><ul><li>Nhận biết và mức độ <strong>yêu thích</strong></li><li>Lý do ngừng dùng</li></ul>",
    },
    sampling_questionnaire_design: [{ sample_types: { value: 1, label: "Main" }, interview_length_minutes: 30, open_question_count: 3 }],
    target_audiences: [
        ...firstVersion.target_audiences,
        { target_audience: LAPSED, gender: { value: 3, label: "Nam/Nữ" }, age_group: "18-45", comment: "Ngừng dùng trong 6 tháng qua" },
    ],
    implementation_area: [area("Hà Nội", USERS, 200, 40), area("Hồ Chí Minh", USERS, 150, null), area("Đà Nẵng", LAPSED, 50, 40)],
    quality_control_requirements: { qc_ratio: 20, qc_sampling: "" },
    pm_required: "Có",
};

const comment = (id: number, type: "feedback" | "response", name: string, created_at: string, content: string, status?: string) =>
    ({ id, type, content, user_id: name.length, user_name: name, created_at, status });

const feedbacks = {
    target_audiences: [
        comment(1, "feedback", "Huong Pham", "2026-10-22T02:10:00Z", "Nhóm đã ngừng dùng cần ghi rõ ngừng bao lâu."),
        comment(2, "response", "Quang Le", "2026-10-22T04:30:00Z", "Đã bổ sung: ngừng trong 6 tháng qua.", "resolved"),
    ],
    implementation_area: [comment(3, "feedback", "Huong Pham", "2026-10-22T02:15:00Z", "Đà Nẵng 90 mẫu trong 1 tuần là khó, có giãn timing được không?")],
};

const version = (number: number, status: string, created_at: string, quotation_data: object, rest: object = {}) => ({
    id: number, version: number, status, quotation_data, created_by_me: false, operations_locked: status === "approved", feedbacks: {},
    created_user: person("Quang Le"), created_at, submitted_user: null, submitted_at: null,
    fm_confirmed_user: null, fm_confirmed_at: null, approved_user: null, approved_at: null, ...rest,
});

export const versions = [
    version(3, "submitted", "2026-10-21T08:20:00Z", latestVersion, { feedbacks, submitted_user: person("Quang Le"), submitted_at: "2026-10-21T10:05:00Z" }),
    version(2, "draft", "2026-10-18T08:20:00Z", { project_information: { ...information, pitch_number: null }, fieldwork_design: { project_types: ["F2F"] } }, { created_by_me: true }),
    version(1, "approved", "2026-10-02T08:20:00Z", firstVersion, {
        submitted_user: person("Quang Le"), submitted_at: "2026-10-03T03:00:00Z",
        fm_confirmed_user: person("Huong Pham"), fm_confirmed_at: "2026-10-05T08:20:00Z", approved_user: person("Nhan Ho"), approved_at: "2026-10-06T08:20:00Z",
    }),
];

const event = (id: number, number: number, action: string, user_name: string | null, created_at: string, data: object | null = null, note: string | null = null) =>
    ({ id, quotation_id: number, version: number, action, from_status: null, to_status: null, user_name, note, data, created_at });

export const quotationEvents = [
    event(9, 3, "code_changed", "Nhan Ho", "2026-10-23T03:00:00Z", { from: "2026-0412", to: "VN2604" }),
    event(10, 3, "name_changed", "Nhan Ho", "2026-10-23T03:00:00Z", { from: "VINAMILK_BHT", to: "Vinamilk Brand Health Tracking Q4" }),
    event(8, 3, "feedback_answered", "Quang Le", "2026-10-22T04:30:00Z", { section: "target_audiences", status: "resolved" }),
    event(7, 3, "feedback_added", "Huong Pham", "2026-10-22T02:15:00Z", { section: "implementation_area" }),
    event(6, 3, "submitted", "Quang Le", "2026-10-21T10:05:00Z"),
    event(5, 3, "withdrawn", "Quang Le", "2026-10-21T09:40:00Z", null, "Bổ sung Đà Nẵng"),
    event(4, 3, "created", "Quang Le", "2026-10-21T08:20:00Z", { from_version: 1 }),
    event(3, 1, "approved", "Nhan Ho", "2026-10-06T08:20:00Z"),
    event(2, 1, "fm_confirmed", "Huong Pham", "2026-10-05T08:20:00Z"),
    event(1, 1, "created", "Quang Le", "2026-10-02T08:20:00Z"),
];
