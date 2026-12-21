# API Reference Summary

Base URL: `/api/v1` (Interactive OpenAPI/Swagger UI at `/api/docs`).

- **Health**: `GET /health`, `GET /health/live`, `GET /health/ready`
- **Auth**: `POST /auth/register`, `POST /auth/login`, `POST /auth/logout`, `GET /auth/me`, `PATCH /auth/profile`, `POST /auth/change-password`, `POST /auth/forgot-password`, `POST /auth/reset-password`, `POST /auth/onboarding`, `POST /auth/switch-organization`, `POST /auth/switch-workspace`, `GET /auth/sessions`, `DELETE /auth/sessions/others`
- **Tenancy**: `GET/PATCH/DELETE /organizations/current`, `GET/POST/PATCH /workspaces`, `GET /search`
- **CRM Core**: `GET/POST/PATCH/DELETE /leads`, `GET /leads/export`, `POST /leads/bulk-assign`, `POST /leads/bulk-delete`, `POST /leads/:id/convert`, `GET/POST/PATCH/DELETE /contacts`, `GET /contacts/export`, `GET/POST/PATCH/DELETE /companies`
- **Sales**: `GET /pipelines`, `GET/POST/PATCH/DELETE /deals`, `GET /deals/export`, `POST /deals/:id/move-stage`, `POST /deals/:id/mark-won`, `POST /deals/:id/mark-lost`, `POST /deals/:id/notes`, `GET/POST/PATCH/DELETE /tasks`, `POST /tasks/:id/complete`, `GET/POST/DELETE /calendar/events`, `GET /activities`, `GET /activities/export`
- **Analytics & AI**: `GET /analytics/dashboard`, `GET /analytics/sales-reports`, `GET /analytics/performance`, `GET/POST /ai/conversations`, `GET/DELETE /ai/conversations/:id`, `POST /ai/conversations/:id/messages`, `POST /ai/insights`, `POST /ai/feedback`
- **Team & RBAC**: `GET /team/members`, `PATCH/DELETE /team/members/:id`, `GET/POST/DELETE /teams`, `GET/POST/PATCH /roles`, `GET/POST /invitations`, `POST /invitations/:id/resend`, `POST /invitations/:id/revoke`
- **Billing**: `GET /billing/plans`, `GET /billing/subscription`, `POST /billing/change-plan`, `POST /billing/cancel`, `GET /billing/invoices`, `GET /billing/payment-methods`, `POST /billing/payment-methods/setup`, `POST /billing/payment-methods/:id/default`, `DELETE /billing/payment-methods/:id`
- **Data Management**: `GET/POST /data-management/imports`
- **Notifications & Public**: `GET /notifications`, `POST /notifications/:id/read`, `POST /notifications/read-all`, `DELETE /notifications/:id`, `POST /contact-requests`
- **Super Admin**: `GET /super-admin/dashboard`, `GET /super-admin/organizations`, `PATCH /super-admin/organizations/:id/status`, `GET/POST /super-admin/plans`, `PATCH /super-admin/plans/:id`
