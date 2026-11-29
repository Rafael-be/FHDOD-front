# Frontend architecture and backend integration

## Source of truth and deployment status

This audit used the local backend repository at `../FHDOD_back` read only. Its checked remote `origin/develop` is `9ea84d0`; the later `integration/fhdod-release-backend` is `c2695ca` and contains report jobs, `shiftName`, TV Wall validation and 48-hour home surveys that are not in that `develop` ref. The frontend implements the contracts from that integration branch, but they must be deployed before these flows can work end to end. No backend, database or infrastructure change was made here.

## Directory rules

Previously, `src/features` held 73 unrelated files. Domain code now lives in `src/modules`: `auth` (session and login), `users` (account and managers), `sectors` (sector management and QR), `forms` (questions and draft publication), `surveys` (public on-site evaluation), `home-surveys` (48-hour campaigns and responses), `analytics` (metrics and charts), `reports` (jobs and previews), `tv-wall` (public display and configuration), `shifts` (CSV sheets), `ombudsman`, `audit`, and `content`. Shared UI remains in `src/components`, HTTP in `src/services/http.ts`, routing and providers in `src/app`, and design rules in `src/styles`. Tests stay next to the code they verify.

Add a page in its domain module and register its route in `src/app/App.tsx`; add navigation in `src/components/layout/AppLayout.tsx` only when needed. Put domain API calls in a service beside the page. Use the shared HTTP client for cookie, CSRF, errors, and request deduplication. Keep cross-domain imports to public services or components; avoid importing another module's private state or duplicating DTOs. Create shared components only when more than one domain uses them.

## Integration matrix

All API responses below use the backend's `{data: ...}` envelope unless a download is binary. Mutating authenticated routes use the session cookie and `x-csrf-token`; public endpoints use no administrative permission. The HTTP client handles 401 session refresh and reports 403 without widening access.

| Domain | Methods and paths | Auth, inputs, response and errors | Frontend status |
|---|---|---|---|
| Auth | `POST /api/auth/login`, `/refresh`, `/logout`, `/change-password`, `/change-email`; `GET /api/auth/me` | Cookie session, CSRF on protected mutations; 401/403 session and role failures | Integrated in `auth`, with session recovery and protected routes |
| Sectors and managers | `GET/POST /api/sectors`, `PATCH /api/sectors/:id`, status and activation routes; manager CRUD and sector assignment routes | Superuser for administration; managers see assigned sectors; 403 on scope failure | Integrated in `sectors` and `users`; server enforces authorization |
| Forms and questions | `GET/PUT/DELETE /api/sectors/:id/form-draft`, readiness, publish, versions and restore; question catalog and create routes | Revision and composition are sent with draft changes; 409 on conflicts; publish readiness remains server controlled | Integrated in `forms`; edits are guarded during navigation |
| Public evaluation | `GET /api/public/sectors/:id/current-form`; `POST /api/public/sectors/:id/submissions`; answers, refresh and close | Published form, attempt/capability and 1–5 or NPS 0–10 rules; rate limit and capability errors | Integrated in `surveys`; emojis and numeric NPS preserved |
| Analytics | `GET /api/analytics/dashboard`, `/global-questions`, `/heatmap`, `/questions/distribution`, `/questions/critical` | Cookie; superuser or sector manager. `from`, `to`, optional `sectorId` or `sectorIds`, optional `shiftName` or `shiftRangeId`; dashboard, sector metrics, distributions and rankings; 400/401/403 | Integrated in `analytics`; `shiftName` requires backend integration branch |
| TV Wall | `GET /api/public/tv-wall`; `GET/PUT /api/tv-wall/config` | Public response contains only enabled, privacy protected indicators; 429 `TV_WALL_RATE_LIMITED`. Config is superuser only | Integrated in `tv-wall`; authenticated view reuses Analytics components, public view stays limited |
| Reports | `GET /api/reports/types`; `POST /api/reports/preview/jobs`, `/reports/jobs`; `GET /api/reports/jobs/:id`, `/result`, `/download` | Cookie and role; CSRF on creation; `type`, date range, optional sector, format for downloads. Jobs: pending, processing, completed, failed, expired. 403, 404, 409, 410 and validation errors | Integrated in `reports`; local previews are invalidated by filter changes without deleting remote jobs. Jobs require backend worker |
| Shifts | `GET /api/shift-sheets/template`, `/current/export`; `POST /api/shift-sheets` | Superuser; CSV upload validated by backend, error details on invalid sheets | Integrated in `shifts` |
| Ombudsman | Public ticket creation; authenticated paginated ticket list, detail and status update | Public submission and restricted administration, pagination and status filters | Integrated in `ombudsman` |
| Content and audit | `GET/PUT /api/pages/:slug`; `GET /api/audit-logs` | Public read or privileged write; audit is restricted and paginated | Integrated in `content` and `audit` |
| Home surveys | `GET/POST /api/home-surveys/campaigns`; detail, invites and statistics; `POST /api/home-surveys/invites/:id/send` and `/revoke`; `GET /api/public/home-surveys/:token`; `POST /api/public/home-surveys/:token/responses` | Manager or superuser for campaigns in authorized sectors; cookie and CSRF on mutations. Public token is 43 URL-safe characters; errors include `INVITE_INVALID`, `INVITE_NOT_SENT`, `INVITE_EXPIRED`, `INVITE_REVOKED`, `INVITE_RESPONDED`, `INVALID_ANSWER`, 429. Invite states: generated, sent, responded, expired, revoked | Implemented in `home-surveys`; depends on backend integration branch and its migration/configuration |

## Home survey flow

A manager chooses authorized sectors and published question versions, then creates a campaign snapshot. Generating an invite does not send it or start the clock. The manager copies the individual link, sends it externally and explicitly registers the send; the backend then sets a 48-hour expiry. The public route loads the snapshot by token and submits one complete response atomically. The backend rejects an invalid, unsent, revoked, expired or already answered invite and enforces one NPS and one standard question per sector. The frontend does not schedule messages or manufacture eligibility data. Statistics are separate from on-site surveys.

## Runtime configuration and remaining checks

Install dependencies with `npm ci`, configure `VITE_API_BASE_URL` only when using a different API origin, and use `npm run dev` for local development. The backend must enable report workers and provision its home survey encryption secret, database tables and rate limiter according to its own deployment documentation. This frontend work did not run migrations or change that configuration.

Automated tests use mocks and verify UI, routing and contract calls. Live end-to-end testing requires the integration backend running with a usable database, authorized accounts, published forms and report workers. Also inspect the institutional TV Wall at Full HD and 4K in a browser; build and DOM tests cannot establish visual layout at those sizes.
