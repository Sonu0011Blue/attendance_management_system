# AMS — Institutional Infrastructure Requirements & Hosting Specification

**Document Version:** 1.0.0  
**Target Institution:** Government College of Engineering (GCOE) Kolhapur  
**System:** College Attendance Management System (AMS)  
**Date:** October 2026

---

## 1. Institutional Sizing & Workload Profile

The College Attendance Management System is engineered to support an autonomous or government engineering college of typical institutional scale:

- **Active Students**: 2,000 to 5,000 students across 6–8 academic departments (Civil, Mechanical, Electrical, Electronics, Computer Science, IT, etc.).
- **Teaching Faculty**: 100 to 250 professors, associate professors, and assistant professors.
- **Academic Hierarchy**: ~40–60 divisions, ~120–180 laboratory batches, 15–20 departmental HODs, 1 Principal/Director, 1 Academic Dean, and Institute Office staff.
- **Concurrent Daily Sessions**: 400 to 800 scheduled lecture and laboratory sessions per day.
- **Peak Traffic Periods**:
  - **Morning Attendance Ingestion**: 09:00–11:30 IST (faculty marking attendance across 40+ concurrent classrooms).
  - **Post-Lunch Attendance Ingestion**: 13:30–15:30 IST (practical lab sessions attendance marking).
  - **Statutory Monthly / Mid-Term Exports**: Generation of 75% threshold deficiency lists and compliance reports for Shivaji University / DTE Maharashtra.

---

## 2. Server Sizing & Hardware Specifications

AMS can be deployed either on a **dedicated college-managed physical/virtual server** within the campus intranet or on a **managed Linux Cloud VPS**.

### Hardware Sizing Matrix

| Metric | Tier 1: Minimum Viable (Pilot / Single Department) | Tier 2: Institutional Recommended (Full College Production) | Tier 3: High-Availability Scalable (Multi-College / High Load) |
|---|---|---|---|
| **Target Audience** | Up to 1,000 students, 50 faculty | **2,000–5,000 students, 250 faculty** | 5,000+ students, 500+ faculty |
| **vCPU Cores** | 2 vCPUs (x86_64 or ARM64) | **4 vCPUs (2.4 GHz+ modern cores)** | 8 vCPUs |
| **System RAM** | 4 GB | **8 GB ECC RAM** | 16 GB ECC RAM |
| **Storage Capacity**| 40 GB SSD | **80 GB NVMe SSD** | 160 GB NVMe (RAID-1 / ZFS) |
| **Storage Type** | Standard SSD / Cloud Block | **High IOPS NVMe SSD (minimum 3,000 IOPS)** | Enterprise NVMe SSD |
| **Swap Space** | 2 GB Swap | **4 GB Swap** | 4 GB Swap |
| **Gunicorn Workers**| 2–3 Workers | **4–5 Workers** | 8–10 Workers |
| **Celery Workers**  | 1 Worker (concurrency 2) | **1 Worker (concurrency 4)** | 2 Workers (concurrency 4) |
| **Estimated Cost**  | ~₹800 – ₹1,200 / month (or free on existing hardware) | **~₹1,800 – ₹3,000 / month (or existing campus rack)** | ~₹4,500 – ₹7,000 / month |

---

## 3. Operating System & Software Stack Requirements

### 3.1 Operating System
- **Supported Linux Distributions**:
  - **Ubuntu 22.04 LTS** or **Ubuntu 24.04 LTS** (Recommended for stability and package support)
  - **Debian 12 (Bookworm)**
  - **Red Hat Enterprise Linux (RHEL) 9** / **AlmaLinux 9** / **Rocky Linux 9**
- **Architecture**: 64-bit (`x86_64` or `aarch64`).
- **Privileges**: Standard non-root system user (`amsuser`) with `sudo` access for initial configuration and service management.

### 3.2 Core Software Dependencies
1. **Python**: Python 3.11 or Python 3.12 (with `python3-venv`, `python3-dev`, `python3-pip`).
2. **Node.js**: Node.js 18.x or 20.x LTS (used only during build time to generate static Vite bundles).
3. **Database**: **PostgreSQL 14, 15, or 16** (PostgreSQL 15 is standard).
4. **Task Broker / Cache**: **Redis 6.2 or 7.x** (`redis-server`).
5. **Reverse Proxy & Web Server**: **Nginx 1.22+** (configured for HTTP/2 and TLS 1.3).
6. **Process Supervisor**: Standard Linux `systemd` (built into modern distributions).
7. **Security Tools**:
   - `certbot` (for automated Let's Encrypt SSL/TLS certificates).
   - `ufw` or `firewalld` (host-level firewall).
   - `fail2ban` (protection against brute-force SSH and API abuse).
   - `gnupg` (for encrypting off-site database backups).

---

## 4. Network, Firewall & Port Architecture

Only ports **80** and **443** should be exposed to the institutional network or Internet. All application services (Gunicorn, PostgreSQL, Redis, Celery) must listen exclusively on the loopback interface (`127.0.0.1` or unix domain sockets).

```
[ Internet / Campus Wi-Fi ]
           │
           │ HTTP (80) / HTTPS (443)
           ▼
┌────────────────────────────────────────────────────────┐
│ Host Firewall (UFW / Firewalld)                        │
│   Allow: 80/tcp, 443/tcp, 22/tcp (SSH from admin IP)   │
│   Block: ALL other incoming ports                      │
└──────────────────────────┬─────────────────────────────┘
                           │
                           ▼
┌────────────────────────────────────────────────────────┐
│ Nginx Reverse Proxy (Port 80/443)                      │
│   - Serves React Frontend SPA (Vite static bundle)     │
│   - Serves Static / Media Assets                       │
│   - Terminates TLS/HTTPS (Certbot / Campus Wildcard)   │
│   - Proxy passes /api/ and /admin/ to 127.0.0.1:8000   │
└──────────────────────────┬─────────────────────────────┘
                           │
                           ▼
┌────────────────────────────────────────────────────────┐
│ Internal Services (Isolated to 127.0.0.1)              │
│   - Gunicorn (Django WSGI): 127.0.0.1:8000             │
│   - PostgreSQL 15:          127.0.0.1:5432             │
│   - Redis Server:           127.0.0.1:6379             │
│   - Celery Worker / Beat:   In-system processes        │
└────────────────────────────────────────────────────────┘
```

---

## 5. Domain, DNS & TLS/HTTPS Requirements

### 5.1 Subdomain Allocation
The college IT administration should allocate an official institutional subdomain:
- **Primary Recommendation**: `attendance.gcoek.ac.in` (or `ams.gcoek.ac.in`).
- **DNS Records Required**:
  - `A` Record: Points `attendance.gcoek.ac.in` to the public static IPv4 address of the server.
  - `AAAA` Record (Optional): Points to IPv6 address if campus network supports IPv6.

### 5.2 TLS / SSL Certificates
Institutional policy mandates HTTPS for all traffic to protect session tokens, OTPs, and student records:
- **Option A (Automated)**: Public Domain using **Let's Encrypt** via Certbot (free, automated 90-day renewals).
- **Option B (Institutional Wildcard)**: If the college already owns a wildcard certificate (e.g., `*.gcoek.ac.in`), the IT department can provide the `.crt` (certificate bundle) and `.key` (private key) files for Nginx.

---

## 6. Institutional Email (SMTP) Requirements

The AMS system relies on email for passwordless OTP logins, attendance threshold warning notices, and correction approvals:

- **Sender Address**: `ams-alerts@gcoek.ac.in` or `attendance@gcoek.ac.in`.
- **Supported Providers**:
  - **Option 1: Campus Mail Relay / Institutional SMTP Server**:
    - Host (e.g., `smtp.gcoek.ac.in` or university relay).
    - Port: `587` (STARTTLS) or `465` (SSL).
    - Dedicated service account with authentication credentials.
    - Delivery Rate: Minimum 500 emails per hour capacity.
  - **Option 2: Cloud Email Relay (e.g., Resend, SendGrid, Amazon SES)**:
    - If the campus mail server has rate limits or lacks DKIM/SPF verification, a managed transactional provider can be used. Resend SMTP credentials can be configured directly in `.env`.
- **DNS Records for Email Delivery**:
  - Ensure SPF (`v=spf1 ...`) and DKIM records are configured on the college domain to prevent student and faculty alert emails from landing in spam folders.

---

## 7. Hosting Comparison: Campus On-Premises Server vs. Cloud VPS

| Evaluation Criterion | College Campus Server (On-Premises) | Cloud Linux VPS (e.g., Cloud Provider in India) |
|---|---|---|
| **Capital Cost** | ₹0 if server hardware already exists in college data center | Ongoing monthly subscription (~₹1,500–₹2,500/mo) |
| **Network Accessibility**| Limited to campus Wi-Fi unless static public IP and port forwarding are provisioned by IT | Accessible 24/7 globally to faculty and students from home and mobile |
| **Power & Uptime** | Dependent on campus generator / UPS during power outages | 99.9% guaranteed uptime, redundant power and cooling |
| **Hardware Maintenance**| Managed internally by college hardware technicians | Managed by cloud infrastructure provider |
| **Data Sovereignty** | 100% on campus premises | Stored in regional datacenter (e.g., Mumbai, India) |
| **Recommendation** | **Excellent for internal pilot or if college has 24/7 data center** | **Recommended for seamless mobile access by faculty and students** |

---

## 8. Exact Questions for College IT Department

Print or forward the following questionnaire to the Head of College IT / Network Administrator:

```markdown
1. Server Provisioning:
   Can the college allocate a Linux server (Ubuntu 22.04 LTS or Debian 12) with
   minimum 4 vCPUs, 8 GB RAM, and 80 GB SSD for hosting the Attendance Management System?
   Alternatively, can the college approve hosting on a cloud Linux VPS?

2. Domain & DNS:
   Can the IT department create an official subdomain (e.g., attendance.gcoek.ac.in)
   pointing to the designated server IP?

3. SSL / HTTPS:
   Does the college have an institutional wildcard SSL certificate (*.gcoek.ac.in)
   we should install, or should we enable automated Let's Encrypt certificates?

4. Institutional SMTP Email:
   Can the IT department provide an SMTP service account (e.g., ams-alerts@gcoek.ac.in)
   with credentials and port 587/STARTTLS for sending OTP login codes and statutory alerts?

5. Network & Firewall Access:
   Will ports 80 (HTTP) and 443 (HTTPS) be open to incoming traffic from campus Wi-Fi
   and external internet connections?

6. Automated Backups:
   Does the college have an institutional network storage / NAS server where encrypted
   nightly database backups can be securely synced?
```
