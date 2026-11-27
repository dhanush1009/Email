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
MONGODB_URI=mongodb+srv://<username>:<password>@cluster.mongodb.net/mailflow?retryWrites=true&w=majority

# JWT Authentication Secret Key
JWT_SECRET=your_super_secret_jwt_key_here

# Redis Connection for BullMQ Queue
REDIS_URL=redis://127.0.0.1:6379

# SMTP Email Delivery Provider (Gmail SMTP / Brevo / AWS SES)
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_USER=your_email@gmail.com
SMTP_PASS=your_16_character_app_password
DEFAULT_FROM_EMAIL=your_email@gmail.com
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

---

## 9. Feature: Automated Email Follow-up & Reply Monitoring

MailFlow incorporates an automated multi-step follow-up and reply monitoring engine designed to increase cold outreach reply rates while protecting sender reputation.

```
+------------------+         Wait 48h (2 Days)          +--------------------+
| Initial Campaign +----------------------------------->| IMAP Mailbox Check |
| Email Dispatched |                                    | In-Reply-To Header |
+------------------+                                    +---------+----------+
                                                                  |
                                   +------------------------------+------------------------------+
                                   |                                                             |
                            [Genuine Reply]                                               [No Reply Found]
                                   |                                                             |
                                   v                                                             v
                   +-------------------------------+                             +-------------------------------+
                   | 1. Mark Status: 'Replied'     |                             | 1. Personalize Step 1 Template|
                   | 2. Auto-Cancel Follow-up 1 & 2|                             | 2. Dispatch Follow-up #1      |
                   | 3. Add to Conversation Thread |                             | 3. Schedule 48h Next Check    |
                   +-------------------------------+                             +-------------------------------+
                                                                                                 |
                                                                                        Wait 48h (2 Days)
                                                                                                 |
                                                                                  +--------------+--------------+
                                                                                  |                             |
                                                                           [Genuine Reply]               [No Reply]
                                                                                  |                             |
                                                                                  v                             v
                                                                    +-----------------------+     +-----------------------+
                                                                    | Cancel Remaining Step |     | Dispatch Follow-up #2 |
                                                                    | Stop Sequence         |     | Final Touchpoint / End|
                                                                    +-----------------------+     +-----------------------+
```

### Key Capabilities

1. **IMAP & Gmail Mailbox Sync (`/api/replies/sync`)**:
   - Secure TLS connection (`imap.gmail.com:993` with TLS `rejectUnauthorized: false`).
   - Analyzes incoming messages and matches replies using:
     - `In-Reply-To` and `References` RFC 822 headers matching `EmailLog.smtpMessageId`.
     - Recipient email address correlation against pending outbound campaigns.
     - Subject normalization matching (strips `Re:`, `Fwd:`, and bracketed tags).
2. **Deterministic Status Transitions**:
   - `Email Sent` -> `Waiting for Reply` -> `Replied` / `No Reply` / `Follow-up Scheduled` / `Follow-up Sent`.
3. **Guaranteed Auto-Cancellation of Pending Follow-ups**:
   - The instant a genuine recipient reply is detected, `nextFollowUpDate` is cleared (`null`), and all pending steps in `followUps` array are immediately transitioned from `scheduled` to `cancelled`.
   - Never sends automated messages once a real conversation has started.
4. **Out-of-Office (OOO) & Auto-Responder Protection**:
   - Checks headers (`auto-submitted: auto-replied`, `precedence: auto_reply`, `x-autoreply`) and subject prefixes (`Automatic reply:`, `Out of Office`).
   - Records the auto-responder into `conversationHistory` with type `inbound_autoreply`.
   - **Crucial Rule**: Does NOT mark the contact as `Replied` and does NOT cancel the 48-hour follow-up sequence.
5. **Reply Tracking Dashboard (`/reply-tracking`)**:
   - Real-time KPIs: Total Sent, Replies Received, Waiting for Reply, No Reply, Follow-ups Scheduled, Follow-ups Sent, Reply Rate %.
   - Recipient Table with search, status filter pills, and date indicators.
   - Slide-over Conversation Drawer displaying full chronological thread history with direction tags (`outbound_initial`, `inbound_reply`, `inbound_autoreply`, `manual_reply`).
   - One-click Mailbox Sync & Interactive Reply Simulator modal for rapid testing.
6. **Follow-up Automation Configurator (`/follow-ups`)**:
   - Per-campaign rule management: delay hours (default: 48 hours / 2 days), touchpoint cap (1 to 4 steps), pause/resume toggle.
   - Multi-step template editor with dynamic variable tags (`{{originalSubject}}`, `{{firstName}}`, `{{companyName}}`, `{{senderName}}`).
   - Manual "Process Due Follow-ups" queue runner.

---

## 10. Feature: Smart Excel Contact Extraction

MailFlow features an automated contact extraction engine for Excel and CSV spreadsheets that isolates target attributes while discarding noisy, irrelevant data.

```
   Raw Uploaded Spreadsheet (.xlsx, .xls, .csv)
   Columns: [Full Name, Work Email, Organization, Mobile Phone, Home Address, Website, Notes]
                                  |
                                  v
             +-----------------------------------------+
             |    Smart Column Detection Heuristics    |
             |   - Name: "Full Name" / First + Last    |
             |   - Email: "Work Email"                 |
             |   - Company: "Organization"             |
             +--------------------+--------------------+
                                  |
               +------------------+------------------+
               | Discard Unneeded Columns            |
               | [Mobile Phone, Home Address,        |
               |  Website, Notes]                    |
               +------------------+------------------+
                                  |
                                  v
             +-----------------------------------------+
             |   Strict 3-Field Extraction & Audit     |
             |   - ONLY Name, Email, and Company       |
             |   - Syntax & In-File Duplicate Guard    |
             |   - Database Duplicate Detection        |
             +--------------------+--------------------+
                                  |
                                  v
             +-----------------------------------------+
             | Interactive Pre-Import Preview Table    |
             | - Inline editing of Name, Email, Company|
             | - Row removal & status validation pills |
             | - Target Group assignment & 1-Click Save|
             +-----------------------------------------+
```

### Key Capabilities

1. **File Format Support**:
   - Supports `.xlsx` (Excel OpenXML), `.xls` (Legacy Excel BIFF8), and `.csv` (Comma-Separated Values).
   - Drag-and-drop upload zone with animated progress indicators.
2. **Intelligent Column Auto-Detection**:
   - Detects Name from `Name`, `Full Name`, `Contact Name`, `Person`, or automatically combines separated `First Name` + `Last Name`.
   - Detects Email from `Email`, `Email Address`, `Contact Email`, `Work Email`, `Mail`, or through regex sampling of column values.
   - Detects Company from `Company`, `Company Name`, `Organization`, `Employer`, `Business`, `Firm`.
3. **Strict Column Exclusion**:
   - Deliberately filters out and ignores phone numbers, street addresses, postal codes, websites, personal notes, and internal CRM IDs.
4. **Comprehensive Validation Summary**:
   - Total Rows Detected
   - Valid Emails Count
   - Duplicate Emails in File
   - Duplicate Emails in Existing Database
   - Invalid Email Syntax Count
   - Missing Names / Missing Companies Count
5. **Pre-Import Editable Preview Table (`/smart-import`)**:
   - Displays **ONLY** Name, Email, and Company.
   - Status indicators: `Valid`, `Duplicate in File`, `Already in Database`, `Invalid Format`, `Missing Data`.
   - Inline row editing and row deletion.
   - Filter pills: All, Valid Only, Duplicates, Issues.
   - Target audience group selector (assign to existing segment or create a new group on the fly).
6. **Safe Batch Database Insertion**:
   - Writes clean, sanitized records to MongoDB with source file metadata and batch IDs.

---

## 11. Feature: Email Validation, Multi-Level Deliverability & Spam Risk Detection Engine

MailFlow features an enterprise-grade multi-level email verification and spam risk detection system that protects sender reputation by validating addresses across syntax, domain, mail exchange (MX), and mailbox deliverability before any contacts can enter the database.

### The Problem That Was Fixed
Previously, the system made an erroneous assumption: if an address had valid syntax and the domain had MX records (such as `nonexistentuser123@gmail.com`), it was incorrectly marked as `VALID`.
**This has been completely investigated and resolved:**
1. **MX records only prove the domain has mail servers, NOT that an individual mailbox exists.**
2. When no external verification API is configured, the application explicitly classifies mailbox existence as `UNKNOWN` rather than fabricating a `VALID` result.
3. Catch-all domains (domains configured to accept arbitrary local parts) are explicitly classified as `CATCH-ALL` and are **never** marked `VALID`.
4. Provider API errors or timeouts are safely classified as `UNKNOWN` and **never** fall back to `VALID`.

```
   Raw Spreadsheet (.xlsx, .xls, .csv)
                    |
                    v
   +---------------------------------------------------------------+
   |   Step 1: Extract Name, Email, Company Only                   |
   +-------------------------------+-------------------------------+
                                   |
                                   v
   +---------------------------------------------------------------+
   |   LEVEL A: Syntax & RFC 5322 Format Check                     |
   |   - Reject missing @, spaces, double dots, length >254        |
   |   - Syntax: Valid | Invalid                                   |
   +-------------------------------+-------------------------------+
                                   |
                                   v
   +---------------------------------------------------------------+
   |   Deduplication Guard (In-File & In-Database)                 |
   |   - Yellow = 'Duplicate' (prevents re-import or resends)      |
   +-------------------------------+-------------------------------+
                                   |
                                   v
   +---------------------------------------------------------------+
   |   LEVEL D: Disposable / Temporary Email Trap Check            |
   |   - 150+ known disposable domains (mailinator, tempmail, etc.)|
   |   - Orange = 'Risky' (excluded by default, requires unlock)   |
   +-------------------------------+-------------------------------+
                                   |
                                   v
   +---------------------------------------------------------------+
   |   Historical Suppression & Account Bounce Audit               |
   |   - Checks previous bounces & unsubscribes in MongoDB         |
   |   - Orange = 'Risky' (suppression list / past hard bounce)    |
   +-------------------------------+-------------------------------+
                                   |
                                   v
   +---------------------------------------------------------------+
   |   LEVEL B & C: Live DNS Domain & MX Exchange Verification     |
   |   - Resolves DNS MX records via dns.promises.resolveMx        |
   |   - Detects non-existent domains (NXDOMAIN -> Invalid)        |
   |   - Detects Null MX (RFC 7505 explicit mail rejection)        |
   |   - Red = 'Invalid' (strictly blocked from database)          |
   +-------------------------------+-------------------------------+
                                   |
                                   v
   +---------------------------------------------------------------+
   |   LEVEL E: Generic Role-Based Detection                       |
   |   - info@, support@, sales@, admin@, billing@, team@          |
   |   - Blue = 'Role-Based' (requires explicit user approval)     |
   +-------------------------------+-------------------------------+
                                   |
                                   v
   +---------------------------------------------------------------+
   |   LEVEL F & G: Mailbox Deliverability & Catch-All Engine      |
   |   - Supported APIs: ZeroBounce, NeverBounce, Bouncer, Abstract|
   |   - Deliverable Mailbox -> Green = 'Valid'                    |
   |   - Undeliverable Mailbox -> Red = 'Invalid'                  |
   |   - Catch-All Domain -> Purple = 'Catch-All' (NEVER Valid)    |
   |   - Provider Timeout / Auth Error -> Gray = 'Unknown'         |
   |   - NO API Configured -> Gray = 'Unknown' (Mailbox Unverified)|
   +-------------------------------+-------------------------------+
                                   |
                                   v
   +---------------------------------------------------------------+
   |   Pre-Import Interactive Verification Dashboard               |
   |   - Dedicated Columns: Email, Syntax, Domain, MX,             |
   |     Mailbox, Final Status, Reason                             |
   |   - Zero database writes until user clicks Confirm Import     |
   |   - Downloadable Excel (.xlsx) / CSV Verification Reports     |
   +---------------------------------------------------------------+
```

### Verification Status Definitions

| Status | Color | Deliverability Meaning | Default Import Rule |
|---|---|---|---|
| **Valid** | **Green** | Provider confirmed mailbox exists, is deliverable, and has no risk flags | Pre-selected for import |
| **Invalid** | **Red** | Malformed syntax, non-existent domain (NXDOMAIN), Null MX, or provider confirmed mailbox does not exist | **Strictly blocked** from import |
| **Risky** | **Orange** | Known disposable/temporary email provider, or address previously bounced / suppressed | **Excluded by default** (unlockable upon review) |
| **Catch-All** | **Purple** | Domain accepts messages for arbitrary addresses; individual mailbox existence cannot be confirmed | **Excluded by default** (never Valid; requires explicit review) |
| **Role-Based** | **Blue** | Generic address (`info@`, `support@`, `sales@`) with valid MX mail servers | **Excluded by default** (requires approval checkbox) |
| **Duplicate** | **Yellow** | Address already exists within the file or existing audience database | Excluded to prevent duplicate sends |
| **Unknown** | **Gray** | No verification API configured, DNS query timed out, or provider result inconclusive | **Excluded by default** (marked as unverified to protect deliverability) |

### Verification Results Table & Report Specification

The interactive dashboard and the downloadable verification report (`POST /api/verify/download-report`) provide multi-level verification audit columns:

1. **Email Address**: Clean recipient address.
2. **Contact / Company**: Extracted name and organization.
3. **Syntax**: `Valid` or `Invalid` (RFC 5322 syntax check).
4. **Domain**: `Active`, `NXDOMAIN` (non-existent), or `Timeout`.
5. **MX**: `Active (<primaryHost>)`, `No MX`, or `Null MX`.
6. **Mailbox**: `Deliverable`, `Undeliverable`, `Catch-All`, `Risky`, `Unverified`, or `Unknown`.
7. **Final Status**: Unified status badge (`Valid`, `Invalid`, `Risky`, `Catch-All`, `Role-Based`, `Duplicate`, `Unknown`).
8. **Reason**: Precise diagnostic reason explaining the exact verification decision.

### External Verification Provider Integration (ZeroBounce, NeverBounce, Bouncer, AbstractAPI)

MailFlow supports the major verification providers via backend environment variables in `.env`:

```env
# Verification Provider Choice: 'zerobounce' | 'neverbounce' | 'bouncer' | 'abstract'
EMAIL_VERIFY_PROVIDER=zerobounce
EMAIL_VERIFY_API_KEY=your_production_api_key_here
```

#### Strict Provider Fallback Guarantees:
- **No API Key**: Mailbox status is set to `unverified` and final status is set to `Unknown` (or `Role-Based`/`Risky`). **Never marks unverified addresses as `Valid`!**
- **Auth Failure (401/403)**: Sets mailbox to `unknown` and final status to `Unknown` with message: `"Provider authentication failed"`.
- **Timeout / Network Error**: Sets mailbox to `unknown` and final status to `Unknown` with message: `"Provider request timed out"`.
- **Catch-All Detected**: Sets mailbox to `catch-all` and final status to `Catch-All`.




