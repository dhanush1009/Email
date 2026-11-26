# MailFlow — Smart Email Automation & Bulk Sender Platform

MailFlow is a modern, production-grade email automation and bulk email sending platform built with **React (Vite)**, **Node.js (Express)**, **MongoDB (Mongoose)**, **BullMQ**, **Redis**, and **Nodemailer**.

Designed for high deliverability, dynamic personalizations, intelligent scheduling, and real-time open/click engagement analytics.

---

## 🌟 Key Features

### 1. Dynamic Personalization Engine (Core Feature)
- **Variable Substitution**: Replace `{{firstName}}`, `{{lastName}}`, `{{companyName}}`, `{{email}}`, `{{jobTitle}}`, `{{phone}}`, `{{currentDate}}`, and custom fields in real-time.
- **Fallback Syntax**: Use `{{firstName|Valued Member}}` or `{{companyName|your organization}}` to guarantee natural copy when recipient data is missing.
- **One-Click Variable Insertion Dropdown**: Insert tags directly at cursor position without memorizing syntax.
- **Live Preview Modal**: Switch between real recipient contacts with responsive Desktop and Mobile client frames.
- **Pre-Flight Validation**: Automatic audit for missing contact variables before dispatching bulk sends.
- **Test Email Dispatch**: Deliver test versions to any custom email with rendered variables.

### 2. Queue-Based Bulk Delivery (BullMQ & Redis)
- **Controlled Queue Workers**: Deliver emails via BullMQ with rate limiting (20/sec) and exponential backoff retries.
- **Duplicate Send Prevention**: Guaranteed idempotency via compound indexes on `(campaignId, recipientEmail)`.
- **Suppression List Compliance**: Automatic exclusion of unsubscribed and bounced contacts to ensure CAN-SPAM and GDPR compliance.
- **Resilient Fallback**: In-memory batch queue runner for zero-downtime environments when Redis is starting up.

### 3. Persistent Email Scheduler & Calendar
- **Interactive Calendar View**: Month/week visual calendar tracking upcoming and historical sends.
- **Timezone Awareness**: Configure delivery for exact local audience timezones.
- **Server Restart Persistence**: Node-cron watchdog queries `ScheduledJob` and `Campaign` models every 30 seconds to execute due jobs even after reboot.
- **Pause & Resume**: Pause actively sending campaigns and resume on demand.

### 4. Verified Analytics & Open/Click Tracking
- **Distinction of Delivery States**: Sent, SMTP Accepted, Confirmed Delivered, Opened, Clicked, Bounced, Failed.
- **Transparent 1x1 Tracking Pixel**: Zero-cache image endpoint (`/api/track/open/:logId.png`).
- **One-Click Unsubscribe**: Fully compliant RFC 8058 unsubscribe header and web landing page (`/api/unsubscribe/:contactId/:campaignId`).
- **Interactive Recharts Charts**: Area activity charts, donut delivery breakdowns, and recipient audit logs.

### 5. Audience & Contact Management
- **Spreadsheet Import**: Support for `.csv`, `.xlsx`, and `.xls` with auto-column mapping.
- **Spreadsheet Export**: Instant export to formatted Excel `.xlsx`.
- **Duplicate & Syntax Detection**: Validates email format and deduplicates against user audience.
- **Groups & Tags**: Organize contacts into cohorts and filter campaigns by segment.

### 6. Email Template Library
Pre-built professional, mobile-responsive HTML templates:
1. **Welcome & Onboarding**
2. **Internship Invitations**
3. **Job Recruitment Outreach**
4. **Business Promotion & Discount Offers**
5. **Event / Webinar Invitations**
6. **Follow-up & Meeting Check-ins**
7. **Weekly SaaS & Tech Newsletters**

---

## 🛠️ Technology Stack

| Layer | Technologies |
|---|---|
| **Frontend** | React 18, Vite 5, Tailwind CSS, React Router DOM v6, Axios, Recharts, Lucide Icons, Canvas Confetti |
| **Backend** | Node.js, Express.js, MongoDB (Mongoose), JWT, bcryptjs, Helmet, Morgan |
| **Queue & Scheduling** | BullMQ v5, Redis (ioredis), Node-Cron |
| **Email Providers** | Nodemailer (Brevo SMTP, Custom SMTP, Ethereal Sandbox fallback) |

---

## 🚀 Quick Start Guide

### Prerequisites
- **Node.js** (v18 or higher)
- **MongoDB** (running locally on `mongodb://127.0.0.1:27017` or MongoDB Atlas URI)
- **Redis** (running locally on `redis://127.0.0.1:6379`, optional — system includes in-memory fallback)

---

### Step 1: Install Dependencies

```bash
# In client directory
cd client
npm install

# In server directory
cd ../server
npm install
```

---

### Step 2: Environment Configuration

Copy the sample environment file in `server/.env`:

```env
PORT=5000
NODE_ENV=development
BASE_URL=http://localhost:5000

# MongoDB URI
MONGODB_URI=mongodb://127.0.0.1:27017/mailflow

# JWT Secret Key
JWT_SECRET=mailflow_super_secret_jwt_key_2026_production

# Redis URL for BullMQ
REDIS_URL=redis://127.0.0.1:6379

# SMTP Configuration (Brevo, AWS SES, or Custom SMTP)
# Leave empty to automatically use Nodemailer Ethereal sandbox with live preview links!
SMTP_HOST=smtp-relay.brevo.com
SMTP_PORT=587
SMTP_USER=
SMTP_PASS=
DEFAULT_FROM_EMAIL=notifications@mailflow.app
DEFAULT_FROM_NAME="MailFlow Platform"
```

---

### Step 3: Run the Application

#### Option A: Running Development Mode (Hot Reloading)

```bash
# Terminal 1: Backend API
cd server
npm run dev

# Terminal 2: Frontend (Vite)
cd client
npm run dev
```
Open **[http://localhost:5173](http://localhost:5173)** in your browser.

#### Option B: Running Production Mode

```bash
# Build frontend
cd client
npm run build

# Start server (serves both API & Frontend on port 5000)
cd ../server
npm start
```
Open **[http://localhost:5000](http://localhost:5000)** in your browser.

---

## 🔑 Default Demo Administrator Credentials

The application automatically seeds a demo administrator and sample contacts on initial launch:

| Field | Value |
|---|---|
| **Email** | `demo@mailflow.app` |
| **Password** | `MailFlow2026!` |

*(You can also click the **"Quick Fill Demo Admin Credentials"** button on the Login page).*

---

## 📡 REST API Reference

### Authentication
- `POST /api/auth/register` — Create new workspace user account.
- `POST /api/auth/login` — Sign in and receive JWT token.
- `GET /api/auth/me` — Get authenticated user profile.
- `PUT /api/auth/profile` — Update sender identity & SMTP credentials.
- `POST /api/auth/test-smtp` — Test SMTP connection.

### Contacts
- `GET /api/contacts` — Paginated contacts with search and group filtering.
- `POST /api/contacts` — Add individual contact.
- `PUT /api/contacts/:id` — Update contact attributes or custom fields.
- `DELETE /api/contacts/:id` — Delete contact.
- `POST /api/contacts/bulk-delete` — Delete multiple selected contacts.
- `POST /api/contacts/import` — Upload CSV or Excel file (`multipart/form-data`).
- `GET /api/contacts/groups` — List contact groups.
- `POST /api/contacts/groups` — Create custom contact group.
- `DELETE /api/contacts/groups/:id` — Delete contact group.

### Campaigns
- `GET /api/campaigns` — List all campaigns with status filters.
- `GET /api/campaigns/:id` — Get campaign details.
- `POST /api/campaigns` — Create campaign draft.
- `PUT /api/campaigns/:id` — Update campaign configuration.
- `DELETE /api/campaigns/:id` — Delete campaign and logs.
- `POST /api/campaigns/:id/send` — Dispatch campaign to BullMQ queue.
- `POST /api/campaigns/:id/schedule` — Schedule future delivery.
- `POST /api/campaigns/:id/cancel` — Cancel scheduled execution.
- `POST /api/campaigns/:id/pause` — Pause sending queue.
- `POST /api/campaigns/:id/resume` — Resume paused queue.
- `POST /api/campaigns/test-send` — Send preview test email.
- `POST /api/campaigns/:id/resend-failed` — Safe retry with duplicate protection.

### Templates
- `GET /api/templates` — Fetch template library.
- `POST /api/templates` — Create custom HTML template.
- `PUT /api/templates/:id` — Edit template.
- `POST /api/templates/:id/duplicate` — Duplicate template.
- `DELETE /api/templates/:id` — Delete template.

### Analytics & Tracking
- `GET /api/analytics/dashboard` — Global KPI metrics, charts & recent activity.
- `GET /api/analytics/campaigns/:id` — Campaign conversion rates.
- `GET /api/analytics/campaigns/:id/logs` — Recipient audit table with timestamps.
- `GET /api/track/open/:logId.png` — Transparent 1x1 tracking pixel.
- `GET /api/track/click/:logId?url=...` — Click tracker and redirect.
- `GET /api/unsubscribe/:contactId/:campaignId` — Unsubscribe landing page.

---

## 🔒 Security & Anti-Spam Compliance

1. **Password Encryption**: bcrypt salt rounds (10) for credential storage.
2. **JWT Security**: Protected Bearer token authentication on all management routes.
3. **Suppression List Enforcement**: Contacts flagged as `isUnsubscribed` or `isBounced` are prevented from receiving future marketing blasts.
4. **Mandatory Unsubscribe Link**: Auto-injected in email footers (`{{unsubscribeUrl}}`) complying with RFC 8058 and CAN-SPAM standards.
5. **Rate Limiting**: Configured express-rate-limit protecting auth endpoints from brute force attempts.

---

## 📄 License
This project is licensed under the MIT License — built for modern production-scale email delivery.
