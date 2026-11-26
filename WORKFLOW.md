# MailFlow — Complete System Architecture, Workflow & Technical Reference Manual

---

## 1. Executive Overview

**MailFlow** is an enterprise-grade automated email scheduler and bulk sender designed for high deliverability, dynamic personalizations, queue-backed background dispatching, and anti-spam compliance.

```
                           +---------------------------------------+
                           |       MailFlow Web Client (Vite)      |
                           |   Dashboard • Builder • Analytics     |
                           +-------------------+-------------------+
                                               |
                                     HTTP / REST API (JWT)
                                               |
                                               v
                           +---------------------------------------+
                           |        Node.js / Express.js API       |
                           |   Controllers • Validation • Security |
                           +---------+-------------------+---------+
                                     |                   |
               +---------------------+                   +---------------------+
               |                                                               |
               v                                                               v
+------------------------------+                               +-------------------------------+
|    MongoDB Database (Atlas)  |                               |       Redis & BullMQ Engine   |
|  Users • Contacts • Groups   |                               |   Job Queue • Concurrency 5   |
|  Campaigns • Logs • Schedule |                               |   Rate Limiter (20/sec)       |
+--------------+---------------+                               +---------------+---------------+
               ^                                                               |
               | Queries due jobs every 30s                                    | Pops job & delivers
               |                                                               v
+--------------+---------------+                               +-------------------------------+
|      Node-Cron Watchdog      |                               |       Nodemailer Delivery     |
|   Persistent Scheduler Job   |                               |  Gmail SMTP / Brevo / Sandbox |
+------------------------------+                               +---------------+---------------+
                                                                               |
                                                                               v
                                                               +-------------------------------+
                                                               |      Recipient Inbox          |
                                                               |  Tracking Pixel • Unsubscribe |
                                                               +-------------------------------+
```

---

## 2. High-Level System Architecture

The application is decomposed into decoupled frontend, backend API, background queue processing, persistent scheduling, and external delivery services.

```mermaid
flowchart TD
    subgraph Client["Frontend Client (React + Vite)"]
        UI_Dash["Dashboard & Analytics (Recharts)"]
        UI_Builder["Campaign Builder & Editor"]
        UI_Preview["Live Preview (Desktop/Mobile)"]
        UI_Contacts["Audience & CSV/Excel Import"]
        UI_Schedule["Calendar & Scheduler View"]
    end

    subgraph Server["Backend API (Express.js)"]
        AuthMiddleware["JWT Authentication Middleware"]
        Router["REST API Router (/api/*)"]
        Personalizer["Personalization Engine (Variable Parser)"]
        Tracker["Tracking Controller (/api/track/*)"]
        UnsubHandler["Unsubscribe Controller (/api/unsubscribe/*)"]
    end

    subgraph DataStore["Data Tier"]
        MongoAtlas[("MongoDB Atlas Database")]
        RedisStore[("Redis Queue Broker")]
    end

    subgraph Workers["Background Services"]
        BullMQWorker["BullMQ Worker (Concurrency: 5, Rate: 20/s)"]
        CronWatchdog["Node-Cron Watchdog (Every 30 seconds)"]
    end

    subgraph EmailProvider["Email Delivery Providers"]
        GmailSMTP["Google Gmail SMTP (smtp.gmail.com:587)"]
        BrevoSMTP["Brevo SMTP Relay"]
        Ethereal["Ethereal Testing Sandbox"]
    end

    Client -->|Axios REST Calls| AuthMiddleware
    AuthMiddleware --> Router
    Router --> MongoAtlas
    Router --> Personalizer
    Router -->|Dispatch Jobs| RedisStore
    
    CronWatchdog -->|Scan Scheduled Campaigns| MongoAtlas
    CronWatchdog -->|Queue Due Jobs| RedisStore

    RedisStore --> BullMQWorker
    BullMQWorker --> Personalizer
    BullMQWorker -->|Nodemailer Transport| GmailSMTP
    BullMQWorker -->|Nodemailer Transport| BrevoSMTP
    BullMQWorker -->|Fallback| Ethereal

    GmailSMTP --> Recipient["Recipient Mailbox"]
    Recipient -->|1x1 Pixel Request| Tracker
    Recipient -->|Click Unsubscribe| UnsubHandler
    Tracker -->|Record Open/Click| MongoAtlas
    UnsubHandler -->|Set isUnsubscribed| MongoAtlas
```

---

## 3. Database Schema & Entity Relationships

The data layer uses MongoDB with 7 Mongoose models, enforce strict compound uniqueness indexes, and maintain historical audit trails.

```mermaid
erDiagram
    USER ||--o{ CONTACT : owns
    USER ||--o{ CONTACT_GROUP : organizes
    USER ||--o{ CAMPAIGN : authors
    USER ||--o{ EMAIL_TEMPLATE : creates
    USER ||--o{ SCHEDULED_JOB : schedules
    CAMPAIGN ||--o{ EMAIL_LOG : produces
    CAMPAIGN ||--o| SCHEDULED_JOB : attaches
    CONTACT ||--o{ EMAIL_LOG : receives

    USER {
        ObjectId _id PK
        string name
        string email UK
        string password "bcrypt hash"
        string company
        object smtpSettings "host, port, user, pass, fromEmail"
        string brevoApiKey
        date createdAt
    }

    CONTACT {
        ObjectId _id PK
        ObjectId userId FK
        string email "Indexed (userId + email unique)"
        string firstName
        string lastName
        string companyName
        string jobTitle
        string phone
        string group
        array tags
        object customFields "Dynamic JSON key-values"
        boolean isUnsubscribed "Suppression list flag"
        boolean isBounced "Suppression list flag"
        date unsubscribedAt
    }

    CONTACT_GROUP {
        ObjectId _id PK
        ObjectId userId FK
        string name "Indexed (userId + name unique)"
        string description
        number contactCount
    }

    CAMPAIGN {
        ObjectId _id PK
        ObjectId userId FK
        string name
        string subject "Supports {{variables}}"
        string body "Supports HTML & {{variables}}"
        string senderName
        string senderEmail
        string replyTo
        string recipientType "all | group | csv"
        string group
        string status "draft | scheduled | processing | completed | paused | failed"
        date scheduledAt
        string timezone
        number totalRecipients
        number deliveredCount
        number openedCount
        number failedCount
        date sentAt
        date completedAt
    }

    EMAIL_LOG {
        ObjectId _id PK
        ObjectId campaignId FK
        ObjectId userId FK
        ObjectId contactId FK
        string recipientEmail "Compound index (campaignId + recipientEmail unique)"
        string recipientName
        string status "queued | delivered | opened | clicked | failed | bounced"
        string smtpMessageId
        string trackingToken
        string errorMessage
        number retryCount
        date sentAt
        date deliveredAt
        date openedAt
    }

    SCHEDULED_JOB {
        ObjectId _id PK
        ObjectId campaignId FK
        ObjectId userId FK
        date scheduledAt "Indexed"
        string timezone
        string status "pending | processing | completed | cancelled | failed"
        date executedAt
    }

    EMAIL_TEMPLATE {
        ObjectId _id PK
        ObjectId userId FK
        string name
        string category "Welcome | Recruitment | Offer | Event"
        string subject
        string html
        boolean isDefault
    }
```

---

## 4. End-to-End Campaign Delivery Sequence

This sequence diagram depicts how a campaign moves from UI configuration through queue ingestion, personalized rendering, SMTP handshake, open tracking, and unsubscribe handling.

```mermaid
sequenceDiagram
    autonumber
    actor User as Marketer / Admin
    participant UI as MailFlow Web Client
    participant API as Express REST API
    participant DB as MongoDB Atlas
    participant Redis as BullMQ & Redis
    participant Worker as Background Worker
    participant SMTP as Gmail / Brevo SMTP
    actor Recipient as Email Recipient

    User->>UI: Configure Campaign (Subject, Body with {{firstName}}, Recipient Group)
    UI->>UI: Validate Personalization Variables (Check fallbacks)
    User->>UI: Click "Send Campaign Now"
    UI->>API: POST /api/campaigns/:id/send
    API->>DB: Query Audience Contacts (Filter by userId & group)
    API->>DB: Check Suppression List (Exclude unsubscribed / bounced)
    API->>DB: Create EmailLog records with status="queued"
    API->>Redis: Enqueue Batch Jobs (BullMQ 'mailflow-bulk-email-queue')
    API->>DB: Update Campaign status="processing"
    API-->>UI: 200 OK (Dispatched count)

    loop For each enqueued recipient job (Concurrency: 5, Limiter: 20/sec)
        Redis->>Worker: Deliver Job (campaignId, contactId, logId)
        Worker->>DB: Fetch Campaign, Contact & EmailLog
        Worker->>Worker: Check for duplicate delivery (Skip if delivered/opened)
        Worker->>Worker: Replace dynamic variables: {{firstName|fallback}}
        Worker->>Worker: Inject Tracking Pixel: <img src="/api/track/open/:logId.png">
        Worker->>Worker: Inject List-Unsubscribe Header & URL
        Worker->>SMTP: Connect via STARTTLS & Send RFC 5322 MIME Message
        alt SMTP Success (250 OK)
            SMTP-->>Worker: 250 2.0.0 OK (messageId)
            Worker->>DB: Update EmailLog: status="delivered", deliveredAt=now()
            Worker->>DB: Increment Campaign deliveredCount & sentCount
        else SMTP Failed (4xx / 5xx)
            SMTP-->>Worker: Error Response
            Worker->>DB: Update EmailLog: status="failed", errorMessage=err.message
            Worker->>DB: Increment Campaign failedCount
        end
    end

    Worker->>DB: Check remaining queued logs (If 0 -> Campaign status="completed")

    Note over Recipient, API: Recipient Interaction Lifecycle
    Recipient->>Recipient: Opens Email in Mail Client
    Recipient->>API: GET /api/track/open/:logId.png (Requests 1x1 Transparent Image)
    API->>DB: Find EmailLog by ID -> Set status="opened", openedAt=now()
    API->>DB: Increment Campaign openedCount
    API-->>Recipient: Returns HTTP 200 with 1x1 PNG image buffer

    opt Recipient clicks Unsubscribe
        Recipient->>API: GET /api/unsubscribe/:contactId/:campaignId
        API->>DB: Update Contact: isUnsubscribed=true, unsubscribedAt=now()
        API-->>Recipient: Renders "Successfully Unsubscribed" HTML page
    end
```

---

## 5. Detailed Functional Workflows

### Workflow 1: Authentication & User Workspace Setup
1. **Registration / Login**:
   - `POST /api/auth/register`: Hashes password using `bcrypt` (10 salt rounds) and stores user.
   - `POST /api/auth/login`: Validates credentials, issues a signed JWT (`HS256`, 30-day expiry).
2. **Profile & SMTP Settings**:
   - Users can store custom SMTP settings (`host`, `port`, `user`, `pass`, `fromEmail`, `fromName`) or Brevo API keys.
   - `POST /api/auth/test-smtp`: Sends an instant verification handshake to the mail server without sending an actual email, confirming credentials are operational.

---

### Workflow 2: Contact Management & Spreadsheet Ingestion
1. **Adding & Editing Contacts**:
   - Stores `firstName`, `lastName`, `email`, `companyName`, `jobTitle`, `phone`, `group`, `tags`, and unstructured `customFields` (JSON).
2. **Duplicate & Syntax Validation**:
   - Validates email formats using standard RFC 5322 regex.
   - Compound index `{ userId: 1, email: 1 }` prevents duplicates per user account.
3. **Spreadsheet Import Pipeline**:
   - Supports `.csv`, `.xlsx`, and `.xls`.
   - File buffer parsed in memory using `xlsx` and `csv-parser`.
   - Headers auto-normalized (e.g. `first_name`, `First Name`, `fname` -> `firstName`).
   - Duplicate contacts are skipped; valid contacts are batch inserted.

---

### Workflow 3: Template Design & Dynamic Personalization Engine
1. **Variable Syntax**:
   - Standard: `{{firstName}}`, `{{lastName}}`, `{{companyName}}`, `{{email}}`, `{{jobTitle}}`, `{{phone}}`.
   - Custom JSON fields: `{{customFields.role}}` or `{{role}}`.
   - System variables: `{{currentDate}}`, `{{unsubscribeUrl}}`.
2. **Default Fallback Syntax**:
   - Syntax: `{{variable|fallbackText}}`.
   - Example: `Hello {{firstName|there}}, opportunity at {{companyName|your organization}}`.
   - When a recipient lacks a `firstName`, the system renders `Hello there`.
3. **One-Click Variable Insertion Dropdown**:
   - In the Campaign Builder, clicking any variable from the dropdown inserts the tag directly at the cursor's selection position inside the subject or body editor.
4. **Pre-Flight Validation Check**:
   - The system inspects template variables against audience contacts. If any variable without a fallback is unpopulated for recipients, a warning badge alerts the sender prior to launch.

---

### Workflow 4: Campaign Builder, Live Preview & Pre-Flight Checks
1. **Desktop & Mobile Live Preview**:
   - Select any real contact from the audience to view the actual rendered subject line and HTML email.
   - Toggles responsive viewport widths (`650px` for desktop, `375px` for mobile).
2. **Test Email Dispatch**:
   - `POST /api/campaigns/test-send` delivers a sample email with rendered variables to a designated test address.
3. **Action Pathways**:
   - **Save Draft**: Saves state with `status: 'draft'`.
   - **Send Campaign Now**: Triggers queue dispatcher.
   - **Schedule Campaign**: Sets future date, time, and timezone with `status: 'scheduled'`.

---

### Workflow 5: Background Queue Processing & Delivery (BullMQ + Redis)
1. **Controlled Queue Ingestion**:
   - `dispatchCampaign(campaignId)` loads recipients, generates `EmailLog` records with `status: 'queued'`, and pushes individual jobs into BullMQ.
2. **Concurrency & Rate Limiting**:
   - `Worker` runs with concurrency of 5 and a rate limit of 20 emails per second.
3. **Anti-Spam & Suppression Check**:
   - Before dispatching, the worker validates:
     - Is `contact.isUnsubscribed === true`? -> Mark log `failed`, reason `"Suppression list (unsubscribed)"`.
     - Is `contact.isBounced === true`? -> Mark log `bounced`, reason `"Suppression list (bounced)"`.
     - Is `emailLog.status === 'delivered'`? -> Skip duplicate send.
4. **Resilient In-Memory Fallback**:
   - If Redis is offline or undergoing maintenance, an asynchronous in-memory batch runner automatically takes over using timed batches.

---

### Workflow 6: Automated Email Scheduling & Persistent Watchdog
1. **Scheduling Configuration**:
   - Allows choosing target calendar dates, times, and timezones.
   - Creates a `ScheduledJob` record in MongoDB.
2. **Persistent Cron Watchdog**:
   - A `node-cron` job runs every 30 seconds (`*/30 * * * * *`).
   - Queries `Campaign.find({ status: 'scheduled', scheduledAt: { $lte: new Date() } })`.
   - On server reboot, any past-due scheduled campaigns that were missed during server downtime are caught and dispatched.

---

### Workflow 7: Real-Time Open/Click Tracking & Analytics
1. **Zero-Cache 1x1 Pixel**:
   - Every sent email receives `<img src="http://.../api/track/open/:logId.png" width="1" height="1" style="display:none" alt="" />`.
   - When the recipient opens the email:
     - `GET /api/track/open/:logId.png` responds with raw 1x1 PNG bytes (`Content-Type: image/png`, `Cache-Control: no-store, no-cache`).
     - Updates `EmailLog.status = 'opened'`, sets `openedAt = new Date()`.
     - Increments `Campaign.openedCount`.
2. **Click Tracking**:
   - Links rewritten to `/api/track/click/:logId?url=encodedTargetUrl`.
   - Redirects recipient while updating `clickedAt` and `clickedCount`.

---

### Workflow 8: Unsubscribe Handling & Anti-Spam Compliance
1. **Mandatory Unsubscribe Link**:
   - Automatically injected into the email footer and into the `List-Unsubscribe` MIME email header.
2. **One-Click Unsubscribe Endpoint**:
   - Recipient clicks `http://.../api/unsubscribe/:contactId/:campaignId`.
   - Contact record updated: `isUnsubscribed = true`, `unsubscribedAt = new Date()`.
   - Displays a clean confirmation landing page.
   - The contact is added to the suppression list and excluded from all future campaigns.

---

### Workflow 9: Safe Resend with Duplicate-Send Protection
1. **Failure Isolation**:
   - When campaigns finish with errors (e.g. temporary server timeout or network drop), clicking **"Resend Failed"** queries only logs where `status IN ['failed', 'bounced']`.
2. **Duplicate Prevention**:
   - Contacts who successfully received the email (`status === 'delivered'` or `'opened'`) are excluded.

---

## 6. Complete REST API Reference

### Auth Endpoints
| Method | Route | Description | Auth Required |
|---|---|---|---|
| `POST` | `/api/auth/register` | Register new user account | No |
| `POST` | `/api/auth/login` | Log in and receive JWT token | No |
| `GET` | `/api/auth/me` | Fetch authenticated user profile | Yes |
| `PUT` | `/api/auth/profile` | Update account details & SMTP config | Yes |
| `POST` | `/api/auth/test-smtp` | Test live SMTP handshake connection | Yes |

### Contact Endpoints
| Method | Route | Description | Auth Required |
|---|---|---|---|
| `GET` | `/api/contacts` | List contacts (supports `search`, `group`, `page`) | Yes |
| `POST` | `/api/contacts` | Create individual contact | Yes |
| `PUT` | `/api/contacts/:id` | Update contact attributes | Yes |
| `DELETE` | `/api/contacts/:id` | Delete individual contact | Yes |
| `POST` | `/api/contacts/bulk-delete` | Bulk delete array of contact IDs | Yes |
| `POST` | `/api/contacts/import` | Upload CSV or Excel file (`multipart/form-data`) | Yes |
| `GET` | `/api/contacts/groups` | List audience groups | Yes |
| `POST` | `/api/contacts/groups` | Create audience group | Yes |
| `DELETE` | `/api/contacts/groups/:id`| Delete audience group | Yes |

### Campaign Endpoints
| Method | Route | Description | Auth Required |
|---|---|---|---|
| `GET` | `/api/campaigns` | List all campaigns (filters: `status`, `search`) | Yes |
| `POST` | `/api/campaigns` | Create new campaign draft | Yes |
| `GET` | `/api/campaigns/:id` | Fetch campaign details | Yes |
| `PUT` | `/api/campaigns/:id` | Update campaign draft | Yes |
| `DELETE` | `/api/campaigns/:id` | Delete campaign and associated logs | Yes |
| `POST` | `/api/campaigns/:id/send` | Dispatch campaign to background queue | Yes |
| `POST` | `/api/campaigns/:id/schedule`| Schedule future campaign execution | Yes |
| `POST` | `/api/campaigns/:id/cancel` | Cancel scheduled campaign | Yes |
| `POST` | `/api/campaigns/:id/pause` | Pause sending queue | Yes |
| `POST` | `/api/campaigns/:id/resume` | Resume paused sending queue | Yes |
| `POST` | `/api/campaigns/test-send` | Send live test email to single recipient | Yes |
| `POST` | `/api/campaigns/:id/resend-failed` | Retry failed recipients with duplicate protection | Yes |

### Template Endpoints
| Method | Route | Description | Auth Required |
|---|---|---|---|
| `GET` | `/api/templates` | Fetch prebuilt and custom templates | Yes |
| `POST` | `/api/templates` | Create custom template | Yes |
| `GET` | `/api/templates/:id` | Get template by ID | Yes |
| `PUT` | `/api/templates/:id` | Update custom template | Yes |
| `POST` | `/api/templates/:id/duplicate`| Clone existing template | Yes |
| `DELETE` | `/api/templates/:id` | Delete custom template | Yes |

### Analytics & Public Tracking
| Method | Route | Description | Auth Required |
|---|---|---|---|
| `GET` | `/api/analytics/dashboard` | Global KPI metrics & charts (`range=7d\|30d\|90d\|all`) | Yes |
| `GET` | `/api/analytics/campaigns/:id` | Detailed campaign conversion stats | Yes |
| `GET` | `/api/analytics/campaigns/:id/logs` | Recipient delivery status table | Yes |
| `GET` | `/api/track/open/:logId.png` | 1x1 transparent open tracking pixel | Public |
| `GET` | `/api/track/click/:logId` | Click tracker and redirect | Public |
| `GET` | `/api/unsubscribe/:contactId/:campaignId` | Public one-click unsubscribe landing page | Public |

---

## 7. Configuration & Deployment

### Production Environment Variables (`.env`)

```env
# Application Port and Base URL
PORT=5000
NODE_ENV=production
BASE_URL=http://localhost:5000

# MongoDB Database Connection
MONGODB_URI=mongodb+srv://mailflow_admin:Dha%402005@mailflowcluster.0ckl9an.mongodb.net/mailflow?retryWrites=true&w=majority

# JWT Authentication Secret Key
JWT_SECRET=mailflow_super_secret_jwt_key_2026_production

# Redis Connection for BullMQ Queue
REDIS_URL=redis://127.0.0.1:6379

# SMTP Email Delivery Provider (Gmail SMTP / Brevo / AWS SES)
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_USER=sdhanush1009@gmail.com
SMTP_PASS=lvuukyhldqktdafb
DEFAULT_FROM_EMAIL=sdhanush1009@gmail.com
DEFAULT_FROM_NAME="MailFlow Platform"
```

### Starting the Platform

```bash
# 1. Start MongoDB (or use MongoDB Atlas cluster URI)
# 2. Start Redis server (port 6379)

# 3. Build Client Assets
cd client
npm run build

# 4. Start Production Server
cd ../server
npm start
```

---

## 8. Troubleshooting & Diagnostics

| Issue | Root Cause | Solution |
|---|---|---|
| `MongoParseError: URI does not have hostname` | Password contains special characters like `@` unencoded | Use `%40` instead of `@` (e.g. `Dha%402005`). `server/config/db.js` includes an auto-sanitizer for this. |
| `535-5.7.8 Username and Password not accepted` | Incorrect Gmail password or missing 16th character | Ensure you are using a 16-character Google App Password (not your personal account password). Check 2-Step Verification is active. |
| `ENOTFOUND sdhanush1009@gmail.com` | Email address entered as `SMTP_HOST` | Set `SMTP_HOST=smtp.gmail.com`. The mail server host must be a hostname, not an email address. |
| `BullMQ: Redis connection refused` | Redis daemon is not running on port 6379 | Start `redis-server.exe --port 6379`. MailFlow automatically switches to its in-memory batch runner if Redis is temporarily unreachable. |
| Emails landing in Spam folder | Missing SPF/DKIM or high volume on fresh account | Warm up your domain gradually, verify domain records in Google Postmaster Tools, and use the built-in rate limiter. |
