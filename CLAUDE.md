# IPSOS Finance Payment — Project Rules

## Project Overview

Internal tool for IPSOS Vietnam to manage field research projects and incentive payments to survey respondents. Key modules:
- **Project Management** — create/manage projects, assign users, track status
- **Transactions** — send gifts via Vinnet (telco top-up) and GotIt (e-voucher)
- **Quotation** — versioned cost quotation per project with approval workflow
- **MiniCATI** — phone survey respondent batches
- **TechcombankPanel** — panel analytics dashboard
- **TradeUnion** — recipient list email campaigns
- **Custom Voucher** — vouchers from a stock of codes in the database (Highlands, spring 2026); switched off

## Stack

| Layer | Technology |
|---|---|
| Frontend | React 18 + TypeScript, Vite, MUI v9 + MUI X date pickers v9, React Router v6, Axios, i18next (English / Vietnamese) |
| Backend | Laravel 11 (PHP 8.2+), Sanctum auth, Maatwebsite Excel |
| Database | MySQL (production), SQLite (local dev) |
| Infrastructure | Docker Compose (frontend + backend + db) |
| Testing & CI | Playwright e2e against a mocked API (frontend), PHPUnit feature tests (backend); GitHub Actions runs the frontend checks |

## Repository Layout

```
IPSOS-FINANCE-PAYMENT/
├── backend/          # Laravel 11 API
│   ├── app/
│   │   ├── Http/Controllers/   # One controller per resource
│   │   ├── Http/Requests/      # Form request validation
│   │   ├── Http/Middleware/    # EnsureUserHasRole, CatiAuthMiddleware
│   │   ├── Models/
│   │   ├── Exports/            # Maatwebsite Excel exports
│   │   └── Constants/
│   ├── routes/api.php          # All REST routes
│   └── database/
├── .github/workflows/frontend.yml   # CI: lint, build, e2e, screenshots against the base branch
├── frontend/
│   ├── e2e/                # Playwright specs; support/mockApi.ts is the fake API, support/test.ts the fixtures
│   └── src/
│       ├── config/
│       │   ├── ApiConfig.ts        # All API endpoint URLs (single source of truth)
│       │   ├── RoleConfig.ts       # RBAC visibility config
│       │   ├── ProjectFieldsConfig.ts
│       │   └── AccountFieldsConfig.ts
│       ├── hook/               # Custom hooks: data fetching + state
│       ├── components/         # Shared UI components
│       │   ├── Shell/          # AppShell: sidebar nav, notification bell, user menu, project switcher, ⌘K palette
│       │   ├── Dialogs/        # FormDialog, ConfirmDialog, GenericDialog, RejectDialog
│       │   ├── Table/          # ResourceTable, ReusableTable, FilterChip, BulkActionBar, RowActions
│       │   ├── Modals/
│       │   └── Sidebar/        # Techcombank sidebar only
│       ├── pages/              # Route-level pages
│       ├── Layouts/            # DefaultLayout, ProjectLayout, TechcombankLayout
│       └── routes/
└── database/                   # SQL schema, migrations, backups
```

## Development Setup

```bash
# Backend
cd backend && cp .env.example .env
php artisan key:generate
php artisan migrate
php artisan serve          # runs on :8000

# Frontend (Node 22)
cd frontend
npm install
npm start                  # Vite dev server on :3000
npm run lint
npm run build              # typecheck + production build into build/
npm run test:e2e           # Playwright against the mocked API (first time: npx playwright install chromium)

# Docker (full stack)
docker-compose up
```

## Frontend Conventions

### API Calls
- All endpoints live in `frontend/src/config/ApiConfig.ts`. Add new endpoints there; never hardcode URLs in components or hooks.
- Parameterised URLs use string `.replace('{paramName}', value.toString())` at call site.
- Auth token is stored in `localStorage` as `authToken` and sent as `Authorization: Bearer <token>`.
- Tokens expire after `sanctum.expiration` minutes (480). Login returns `expires_in`; `AuthContext` keeps the expiry in `localStorage` as `authTokenExpiresAt` and signs out on time (timer plus a check when the tab regains focus). A 401 from the API also signs out.

### Custom Hooks Pattern
Every resource has a dedicated hook in `frontend/src/hook/use<Resource>.ts`. The hook:
- Manages its own `ActionState` (`type | loading | error | message`)
- Exposes `fetchX`, `addX`, `updateX`, `deleteX` functions via `useCallback`
- Triggers `useEffect` on filter/pagination state changes

```ts
// ActionState shape — keep this consistent across all hooks
const [actionState, setActionState] = useState<ActionState>({
  type: 'idle',
  loading: false,
  error: false,
  message: ""
});
```

### Role-Based UI (RBAC)
- Visibility is configured in `frontend/src/config/RoleConfig.ts` via `BaseVisibility` + per-role `override` objects.
- Use `buildVisibility(role)` (or the `useVisibility()` hook) to get a merged visibility object; never check roles inline with string comparisons in JSX.
- Action/page permissions live in `ROLE_ACCESS` (mirrors `ensureUserHasRole` in `backend/routes/api.php`); check them with `hasRole(user?.role, ROLE_ACCESS.x)`.
- Routes: wrap pages with `<ProtectedRoute allowedRoles>` / `<RoleGate allowedRoles>`. Project sub-pages take their roles from `ProjectNavConfig.ts`, which also drives the project sidebar; top-level pages are listed in `AppNavConfig.ts`.
- Backend roles: `Admin`, `Finance`, `Scripter`, `Researcher`, `Field Manager`.

### UI Language
- The internal UI is available in English (default) and Vietnamese. Users switch in the account menu, or on the sign-in and password pages; the choice is kept in `localStorage` as `language`.
- Text lives in `frontend/src/i18n/locales/{en,vi}/*.json` (`common`, `nav`, `auth`, `projects`, `gifts`, `transactions`, `finance`, `statistics`, `quotation`, `settings`, `accounts`, `interviewers`, `cati`, `dashboard`) and is read with `useTranslation()`: `t("common.actions.save")`. Add every new string to both languages; the Vietnamese files are typed against the English ones, so a missing key fails the build.
- Labels kept in config files (`AppNavConfig`, `ProjectNavConfig`) are `TranslationKey`s; column configs (`transactionColumns()`, `employeeColumns()`, `catiBatchColumns()`) are functions so they read the current language, shown with `tKey(key)` inside a component that calls `useTranslation()`. Values that come from the data are looked up with `translateDataValue()`.
- Dates, statuses and field timing go through `utils/format.ts`, which follows the language (Vietnamese dates are `DD/MM/YYYY`; numbers keep `1,234,567` in both). MUI and the date pickers get their Vietnamese text from `i18n/AppLocaleProvider.tsx`.
- Not translated: respondent-facing pages (`CustomVoucher*`) and the interviewer screen (`MiniCATI`) stay Vietnamese; Excel import/export column headers stay as they are, since they are the file format users rely on; data from the database and messages from the backend are shown as sent.
- Counts use i18next plurals (`key_one` / `key_other`, called with `count`); pass the formatted number separately (`{{n}}`). Excel files generated in the browser keep English headers in both languages.
- Every page inside the app shell is translated. Quotation and operations field labels come from the Excel templates (`storage/schema/*_template.xlsx`) and are shown as written there. `ProgressReport` (`/progress`) is a mock-data prototype and stays English.

### Component Rules
- Use **MUI v9** components (`@mui/material`). Do not introduce a second UI library.
- MUI v9 API: `<Grid size={{ xs: 12, md: 6 }}>` (no `item`/`xs` props); spacing, colour and font weight go in `sx`, not as props (`<Typography mt={1}>` no longer works); sub-component props go through `slotProps` (`htmlInput`, `input`, `paper`, `primary`…), not `inputProps`/`PaperProps`/`primaryTypographyProps`; busy buttons use `<Button loading>`. Outline icons are named `XOutlineOutlined` (e.g. `DeleteOutlineOutlined`).
- Shared dialogs: `FormDialog` for short forms, `ConfirmDialog` for yes/no, `DetailDrawer` for details and long forms, `GenericDialog` for other custom content, `RejectDialog` for rejection with reason.
  Open `ConfirmDialog` through `useDialog()` (`<ConfirmDialog {...dialogProps} />`); use `tone: "danger"` plus an explicit `confirmText` for destructive actions. Never use `alert()` / `window.confirm()`.
- Feedback: never open a dialog only to show a message. Short confirmations and errors go to `useToast().showToast(message, severity)` from `contexts/ToastContext.tsx`; results the user needs to read (bulk send, skipped import rows) go in an inline `Alert`, e.g. `ResourceTable`'s `banner`.
- Buttons: plain MUI `variant="contained"` / `color="inherit"`; colors come from the theme in `config/ThemeConfig.ts`. Do not add CSS button classes.
- Page headers: top-level pages start with `<PageHeader title description actions />` (at most one contained button in `actions`).
- Project sub-pages: the header and breadcrumbs come from `ProjectLayout`, with title and description from `config/ProjectNavConfig.ts` (register new pages there, with their `group`); put page actions in `<ProjectPageActions>` and read project data with `useProjectContext()`.
- Lists: use `ResourceTable` (status `tabs`, search, `FilterChip` filters, `BulkActionBar`, `banner`, `EmptyState`, `onRowClick`) with `RowActions` for per-row actions; it wraps `ReusableTable`, which is used directly only for tables inside other components. Do not write one-off `<Table>` implementations.
- Charts: the statistics charts live in `components/Statistics/` (`TrendChart`, `HourChart`, `WeekHourHeatmap`, `WaitDistribution`, `BreakdownTable`) and share `chartKit.tsx` (axis ticks, tooltip, legend, one tab stop with arrow keys). New charts follow the same rules: bars at most 24px wide with a rounded data end, provider colours from `PROVIDER_STYLES`, one y-axis, a legend for two or more series, a tooltip on hover and keyboard focus. Wrap a chart or page block in `SectionCard`.
- Data display: `StatCard` for headline numbers, `CellStack` for two-line cells, `ProviderBadge` for Vinnet/GotIt, `SampleProgress` for sample progress, `UserAvatar` for people. Provider colours come from `PROVIDER_STYLES` in `config/ThemeConfig.ts`.
- Icons: prefer `@mui/icons-material` or `@phosphor-icons/react`.

### Unsaved Changes
- A page with a long form calls `useUnsavedChanges(dirty)` and shows its question in a `ConfirmDialog`. It needs the data router in `App.tsx`; do not go back to `<BrowserRouter>`.

### State Management
- No Redux. Local state + custom hooks only.
- Server state uses plain Axios inside hooks (not React Query), following the existing `ActionState` pattern.

### Testing
- `frontend/e2e/*.spec.ts` (`app.spec.ts`, plus `quotation.spec.ts`, `notifications.spec.ts`, `gifts.spec.ts` and `vouchers.spec.ts`) drive the real UI against `e2e/support/mockApi.ts` with a fixed clock. A test fails on any console error, so React/MUI warnings about props, keys or nesting count as failures.
- When a page calls a new endpoint, add its response to `mockApi.ts`. When you add a page or change a flow, extend the matching spec and `capture()` the screen.
- CI (`.github/workflows/frontend.yml`) runs lint, build and e2e on every PR that touches `frontend/`; these must pass. It also screenshots the base branch and the PR and compares them; changes show up as a warning, with before/after images in the `visual-diff` artifact.

## Backend Conventions

### Controllers
- One controller per resource. Keep controllers thin — business logic in models or service classes.
- Return JSON with consistent shape: `{ status_code, message, data }`.

### Routes
- All routes in `backend/routes/api.php`.
- Protected routes go inside `Route::middleware(['auth:sanctum'])->group(...)`.
- Role protection: `.middleware('ensureUserHasRole:Admin,Finance')` (comma-separated, case-sensitive as defined in `EnsureUserHasRole`).

### Form Requests
- Validate all incoming data in a dedicated `FormRequest` class in `app/Http/Requests/`. Never validate in controllers.

### Naming
- Controller methods: `index`, `show`, `store`, `update`, `destroy` (Laravel resource convention).
- Non-resource actions use descriptive names: `updateStatus`, `assignUsers`, `bulkImport`.

## Security Rules

- Never commit `.env` files. Only `.env.example` is tracked.
- The `private_key.pem` file (deleted from git history) must never be re-added.
- Auth token in `localStorage` is acceptable for this internal tool — do not change storage mechanism without explicit discussion.
- All admin-only routes must have `ensureUserHasRole:Admin` middleware on the backend. Frontend visibility gates alone are not sufficient.
- Input from external providers (Vinnet, GotIt API responses) must be validated before storing.

## Quotations

- `QuotationWorkflow` is the only place that changes a quotation. Steps (submit, FM confirm, approve, withdraw) are declared in `STEPS` with their roles and status moves; each one locks the row, checks it and writes a `quotation_events` row. Do not update `status` anywhere else. A refused step throws `QuotationException` (JSON answer with its status). A step the version is no longer in the right status for answers 409, not 403: the frontend sends every 403 to the error page.
- The internal code and the project name are shared with Project settings. Changing one there (`QuotationWorkflow::followProjectIdentity`) writes it into every version not approved yet, with a `code_changed` or `name_changed` event; an approved version shows and copies the project's current values (`Quotation::currentData()`) while the approved ones stay stored. What is typed in a draft still reaches the project on approval only; the page warns while they differ. A name that differs in upper and lower case only counts as the same, and the project keeps its spelling.
- New versions start through `Quotation::startVersion()`, which numbers them under a project lock (`project_id` + `version` is unique).
- Whoever created a version cannot approve it. The project's code, name, platform and objectives are taken from the quotation on approval, never from a draft: survey links look a project up by code and name. Operations and estimated cost are locked once approved.
- Feedback is one row per comment in `quotation_feedbacks`; the old JSON column `quotations.feedbacks` is only kept as a backup.
- The quotation, operations and template routes need `ensureProjectMember` (Admins pass) on top of the role check.
- The form comes from `storage/schema/quotation_template.xlsx`. Its `required` column is enforced on submit (`QuotationTemplateService::missingRequired`), so set it to 1 only for what is really needed; drafts may be incomplete. For repeater columns it applies when a row is added.
- A submitted version keeps its form in `schema_snapshot`; drafts follow the current template. Never rename a `field_name` that has data: change the label instead. Run `php artisan quotation:check-template` (`--file=` for a copy) after editing the Excel file.
- The page (`pages/Project/Quotation/`) is drawn from the template; no field is named in the components. `quotationSchema.ts` holds the pure rules (sections, missing fields, comparing versions, dependent choices) and is the only place with special field names; `missingFields` mirrors `missingRequired`, so change both together. `SchemaDocument` is the read view and `SchemaForm` the edit form; Operations uses the same two.
- Fields are shown per project type (F2F, CLT, HUT, CATI). Older projects have none: a draft then asks for the type before showing the form and cannot be submitted without it; a version already submitted shows every field.
- The draft being edited lives in `Quotation.tsx`, not in the tabs. The project type decides the form, so changing it asks first and then loads the form of that type. Saved text from the editor is shown through `RichText`, never as raw HTML.
- Operations and estimated cost belong to one version and are not copied to a new one.

## Notifications

- Every row written to `quotation_events` reaches `QuotationNotifier` (through `QuotationEvent::booted`), which writes one `notifications` row for each active person who can open the quotation, except whoever did it. A new draft is not announced; never create quotation notifications anywhere else.
- To announce another action: add it to `QuotationNotifier::MESSAGES`, to `nav.notifications.types` in both languages and to `describe()` in `NotificationBell.tsx`. The backend stores what happened in `data`; the page words it in the reader's language, and `message` is only the English fallback.
- Feedback comments add up in one notification (`data.count`) until it is read.
- `voucher_qr_limit` is the only type from elsewhere: `VoucherQrAccess` writes it, for Admins.
- The bell (`components/Shell/NotificationBell.tsx`) reads `NotificationContext`, which checks the unread count every minute while the tab is visible. In-app only, no email.

## Working with External Payment Providers

### Live and test respondents
- `ProjectRespondent::environmentFor()` is the only rule: test while the project is Upcoming (`in coming`) or On hold, or when the interviewer code (In field) or location code does not start with HN, SG, DN, CT or MA. Respondents imported with an amount of their own (`gift_amount`) may leave those codes empty; then only the project status counts.
- A test respondent's gift is marked as received without calling Vinnet or GotIt. The stored `environment` is re-checked against the current project with `syncEnvironment()` when a gift is sent, and the Gifts page shows a Test chip.

### Gifts sent from the web (Gifts page)
- An import row needs `PhoneNumber`, `Amount` (VND) and `Channel`; `DeliveryMethod` is `sms` when empty. `ImportProjectRespondentsRequest` cleans and checks the rows, `OfflineRespondentImportService` compares them with the project and stores them. Empty ids are numbered `GIFT-0001`, `GIFT-0002`... per project.
- One respondent can also be typed in, or changed while waiting (`GiftRespondentDialog`). Adding uses the import endpoint with one row and editing (`PUT .../offline/respondents/{id}`) the same rules, so change them in the request and the import service only. `created_by`, `edited_by` and `gift_note` record who and why; survey respondents cannot be edited.
- Sending from the page (`mode: offline`) uses the stored phone number and delivery method, not the ones in the request, and stops with `status_code` 909 when the gift was edited meanwhile: a page opened earlier must not send to an old number.
- The amount goes to `project_respondents.gift_amount` and replaces the price table. Always read a gift's value with `ProjectRespondent::giftAmount()`. Files with a `PriceLevel` such as `main` still work and then need province, interviewer and location.
- `employee_id`, `province_id` and `location_id` can be null, so reports must `leftJoin` employees and provinces; an inner join drops paid gifts.
- Delivery (`delivery_method`): `sms`; `email` (`RespondentGiftMail`, sent in the request); `qr`, where staff open the code on the Gifts page (GotIt only on this page, Vinnet has no link). Email is refused before anything is bought when there is no address or `MAIL_MAILER` is `log`: that mailer would write the voucher into the log.
- `voucher-qr` (Admin) gives the link and its QR code for one respondent, when the gift is meant for QR or was bought but never delivered. The code is made on our server; never send a voucher link to an outside QR service.
- Only a waiting respondent can be deleted: their transactions go with them, and a paid gift must stay on record.

### Voucher QR codes
- Switched off for now: `VOUCHER_QR_ENABLED` (default false) decides whether codes can be opened, whether `qr` can be chosen or imported on the Gifts page, and whether a waiting `qr` gift is bought (`status_code` 910). The page reads it from `meta.qr_enabled`. The history stays available, and gifts from survey links are not affected.
- `VoucherQrAccess::open()` is the only way for staff to get a voucher link. It writes a `voucher_qr_views` row before the code is given (no row, no code), under a lock per account. Never return a link or code from another endpoint, and never store one in that table.
- One account can open 20 different vouchers in 10 minutes and 100 a day (`VOUCHER_QR_PER_10_MINUTES`, `VOUCHER_QR_PER_DAY`); a voucher counts once, when the account first opens it. Refused with 429 and recorded as `blocked`.
- A voucher somebody opened before needs a reason, except for the same person within 15 minutes. Without one the answer is 422 with the earlier openings.
- Reaching a limit tells the other Admins (`voucher_qr_limit`, one unread notification per account). It opens `gifts?qr_by={user}`, the history of that person in all projects, where the order codes can be copied for GotIt and for "Find by list" on the GotIt vouchers tab.
- IP addresses are no longer recorded or shown; the column `ip_address` only holds values of older rows.
- The rows are never changed or deleted, and foreign keys keep a voucher that was opened from being deleted.

### Interview and gift statistics
- `TransactionStatisticsService` feeds the Statistics page of a project and the Analysis tab of Finance (project id 0 = all projects, Admin and Finance only). The summary, the interview list and the Excel export read the same rows, so change the rule in one place.
- It counts every live interview; a gift is a successful Vinnet or GotIt transaction. "To review" is a gift sent more than `REVIEW_TOLERANCE_MINUTES` before the interview ended. Offline imports are left out of the timing figures.
- Filters live in the URL (`useStatisticsFilters`). Each breakdown ignores the filter on its own dimension, so picking an interviewer, a wait or an hour narrows the other charts.

### Excel exports
- Backend exports go through `XlsxStreamWriter`. A column headed `Symphony` is always written as text (`TEXT_HEADINGS`), so new exports get it by using that heading; add other codes there.
- File names come from `exportFileName()` in `frontend/src/utils/exportFile.ts`: what is in the file, the project (`VN2604`, `3-projects`, `all-projects`), then the period of the rows or, without one, the day of the export, e.g. `transactions_2026-10-01_to_2026-10-31.xlsx`, `gift_recipients_sent_VN2604_2026-11-02.xlsx`. Files made by the server are fetched with `downloadExport()`; the name the server sends is only a fallback.
- `GiftRecipientsExport` (Gifts page, Admin) is the list as filtered there, with the columns of the export by project: phone numbers masked, no voucher link, code or serial. A waiting gift shows its planned amount.
- Finance reports also list vouchers GotIt cancelled (`ProjectGotItVoucherTransaction::CANCELLED_PATTERN`; old ones were typed by hand). The export by date has one row per transaction, in the period the gift was bought, whatever happened to it later; `CancelledVouchersExport` lists the cancelled vouchers with the same columns, all of them or those bought in a period. `CancelledVouchersByProjectsExport` does the same for the export by project, with that file's columns; both extend the export they follow, so a new column appears in both files.

### Respondent-facing endpoints
- The gift routes (`/project-management/vinnet/*`, `/gotit/*`, `/project/*`) have no login; the respondent token is the credential. Looking a gift up again (`check-transaction`) needs the token of the respondent who owns that transaction (`ProjectRespondentTokenService::respondentForTransactionLookup`). The token of a gift sent from the Gifts page is refused there: the page lists it for every row, so it would give all vouchers away past `VoucherQrAccess`.
- The `custom-voucher/*` routes are switched off by the `CampaignEnded` middleware: anybody who knew an interviewer code and a batch id could empty the stock with made-up phone numbers. Before another campaign uses them, `authenticate-token` has to check that the request comes from the survey script. Pages, code and data were kept.
- Sending a gift holds one per-respondent lock for both providers (`ProjectRespondent::giftLock()`), so a double click cannot buy twice. A respondent whose gift already went out through one provider is refused by the other (`deliveredGiftChannel()`, `status_code` 502, which the survey scripts treat as "gift already recorded"), so re-opening an interview neither buys a second gift nor changes the recorded channel. A refusal sent after the gift was delivered is not recorded either (same code).
- The transactions list and the date export take the provider of each row from the transaction itself (`CASE WHEN pvt.id IS NULL ...`), not from `project_respondents.channel`, which says `other` after a refusal. `php artisan gifts:fix-channels` reports (and with `--apply` corrects) respondents whose channel or refused status contradicts the gift they were delivered.
- Telescope stores whole requests and answers, and with `APP_ENV=local` anyone can read them at `/telescope`. `TelescopeRedactor` hides links, codes, tokens and passwords by their key; add the key of any new secret field there. Keep `TELESCOPE_ENABLED=false` in production.
- Never log card PINs, voucher links or codes, the secret half of a respondent token, the project `remember_token`, or provider keys (Vinnet merchant key, GotIt API key). Log the public half of a token (`Str::before($token, '.')`) and transaction ids instead.

### CMC Telecom (SMS)
- `APICMCObject::send_sms()` follows CMC's API document of 30/01/2026. A refusal has no `data`, only `code` and `message`; it comes back as `status` + `statusDescription` and is stored in `sms_status` with its code. It throws only when it is unknown whether the message was sent, and never sends twice. Pass our transaction id as the third argument: CMC keeps it as `id`.
- It uses plain cURL because Telescope records requests of Laravel's HTTP client, password and card codes included. Create it with `app(APICMCObject::class)` so tests can replace it. Messages are sent without accents (`useUnicode: false`), at most 700 characters.

### Vinnet (telco top-up)
- Transactions use RSA-signed payloads. Crypto logic lives in `frontend/src/utils/CryptoCustom.ts`.
- Merchant key can be rotated via the Finance panel.

### GotIt (e-voucher)
- Account balance tracked via deposit records in `AccountDeposit`. Each deposit keeps who added it (`created_user_id`) and an optional note; the GotIt card on the Finance page lists them under Deposit history.
- Deposits are never deleted or entered as negative amounts. A mistaken one is voided (`voided_at`, `voided_by`, `void_reason`; `POST gotit/account/deposits/{id}/void`, reason required): it stays in the history struck through and `AccountDeposit::notVoided()` leaves it out of the balance. The confirmation after adding a deposit offers Undo, which voids it the same way.
- Vouchers GotIt cancelled are marked on the GotIt vouchers tab of Finance (`GotItVoucherCancellation`, Admin and Finance): the status becomes `Voucher được cancelled by GotIt ngày dd/mm/yyyy`, with `cancelled_on`, `cancelled_by` and `cancel_note`. It only records, nothing is sent to GotIt; the amount returns to the balance and the respondent cannot get the old voucher again (`status_code` 907).
- `useToast().showToast(message, severity, { label, onClick })` adds an action button to a toast (kept on screen for 10 seconds).
- Each transaction debits the balance; check balance before sending.

## Git & Branching

- Branch from `main`. Branch naming: `feat/<short-description>` or `fix/<short-description>`.
- Commit messages: `feat:`, `fix:`, `refactor:` prefixes.
- Do not force-push to `main`.
- Do not commit build artifacts (`frontend/build/`).

## Things to Avoid

- Do not add new npm packages without checking if MUI or an existing dependency already covers the need.
- Do not introduce `any` types in new TypeScript code. Extend existing config types or add new ones in `*Config.ts` files.
- Do not add comments that describe *what* code does. Only add comments when the *why* is non-obvious.
- Do not create additional CSS files — use MUI's `sx` prop or extend `frontend/src/assets/css/` files that already exist.
- Do not skip Laravel form request validation for new endpoints.
