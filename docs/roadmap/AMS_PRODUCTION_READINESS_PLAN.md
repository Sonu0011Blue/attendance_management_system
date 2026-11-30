# AMS — Production Readiness Plan

Assessment date: 2026-11-30
Status: **No hosting, domain, email provider or certificate has been selected, purchased or provisioned.** Nothing in this plan authorises purchasing or provisioning; every such step needs institutional approval.

Related: [Institutional Action Items](AMS_INSTITUTIONAL_ACTION_ITEMS.md) · [Roadmap R11, R14–R18](AMS_MASTER_IMPLEMENTATION_ROADMAP.md) · existing guides in `docs/deployment/` (to be reconciled with this plan during R15)

---

## 1. Current readiness snapshot

| Area | State | Blocking issue |
|---|---|---|
| Application security | Not ready | P0 authorization and file-exposure gaps (GAP-SEC-01…10) |
| Data correctness | Not ready | Calculation inconsistency, fabricated report data (GAP-ATT-01, GAP-RPT-01) |
| Database | Unverified | No executed PostgreSQL run (GAP-DB-01) |
| Background jobs | Undecided / broken | Staging cannot boot; Celery vs polling (GAP-OPS-01, RC-01) |
| Backups | Partially ready | No PostgreSQL backup or restore evidence (GAP-OPS-02) |
| Deployment artefacts | Partially ready | Compose staging broken; Nginx serves `/media/` publicly; no TLS config; `backend/media` not excluded from images |
| Monitoring | Minimal | Health/readiness/metrics endpoints exist; no alerting |
| CI/CD | Not ready | 23/23 recent CI runs red (GAP-QA-01) |
| Institutional prerequisites | Not started | Hosting, DNS, SMTP, datasets, policies |

---

## 2. Target production architecture

```
                 Internet / campus network
                          │ HTTPS 443 (TLS 1.2+, HSTS)
                    ┌─────▼──────┐
                    │   Nginx    │  static SPA build, /static/, private-file X-Accel,
                    │            │  rate limits, security headers, request size limits
                    └─────┬──────┘
                          │ HTTP (loopback / private network)
                ┌─────────▼─────────┐
                │ Gunicorn + Django │  2–4 workers × 2 threads
                └───┬─────────┬─────┘
                    │         │
        ┌───────────▼──┐  ┌───▼──────────────────────────┐
        │ PostgreSQL 15│  │ Notification dispatch         │
        │ (or 16)      │  │  mode A: Redis + Celery worker│
        │ local disk,  │  │          + Celery Beat        │
        │ daily backup │  │  mode B: polling worker       │
        └──────────────┘  │          (systemd/compose)    │
                          └──────────────┬────────────────┘
                                         │ SMTP submission (587/STARTTLS or 465)
                                  Institutional SMTP relay
                                  or transactional provider
 Backup scheduler → encrypted dumps → off-host storage (institution-owned)
 Monitoring: uptime check on /api/v1/health/ready/, error alerting, log rotation
```

### Component requirements

| Component | Requirement | Notes |
|---|---|---|
| OS | Ubuntu 22.04/24.04 LTS or RHEL-compatible, with automatic security updates | Owned by college IT or the hosting provider |
| Reverse proxy | Nginx ≥ 1.24 | Config based on `deploy/nginx/staging.conf`, **without** the public `/media/` alias (R3.1) and **with** TLS |
| App server | Gunicorn (Python 3.11) under systemd or Docker | `--timeout` ≥ 120 s for report generation |
| Frontend | `npm run build` artefacts served by Nginx | Built in CI; no Node runtime in production |
| Database | PostgreSQL 15/16, UTF-8, `Asia/Kolkata` app TZ (DB in UTC) | Dedicated DB user with least privilege; separate restricted role for the audit trigger (R2.8) |
| Cache | Django DatabaseCache (current) or Redis | DatabaseCache needs `createcachetable` in the deploy steps |
| Broker / jobs | Mode A: Redis 7 + Celery worker + Celery Beat; Mode B: polling worker + cron/systemd timers | Decision INST-01/RC-01 |
| Email | Institutional SMTP relay or a transactional provider; SPF, DKIM and DMARC for the sending domain | INST-13 |
| TLS | Certificate for the AMS hostname (Let's Encrypt or institutional CA) | INST-22 |
| Backups | Daily encrypted `pg_dump -Fc`, off-host copy, weekly restore drill | INST-14 |
| Monitoring | External uptime check; error alerting (email); disk/CPU alarms; backup-age alarm | — |
| Logs | JSON logs to journald/files with logrotate (14–30 days, per INST-16) | No PII in logs (R11.4) |

### Indicative sizing (≈ 3,000 students, ≈ 200 staff, peak at period change)

| Resource | Minimum | Recommended |
|---|---|---|
| vCPU | 2 | 4 |
| RAM | 4 GB | 8 GB |
| Disk (SSD) | 40 GB | 80–100 GB (DB, media evidence, local backup staging) |
| Bandwidth | Low (text API, small PDFs) | — |
| Off-host backup storage | 50 GB | 100 GB+ with retention per policy |

These are engineering estimates. The R12.4 load test must confirm them before hardware is finalised.

---

## 3. Hosting options comparison

> **Cost figures are indicative order-of-magnitude estimates from general market knowledge. They were not researched for this audit, and current quotes must be obtained before any decision.** No provider has been contacted.

| Criterion | A. College-managed Linux server (on-premise) | B. Linux VPS (provider-managed hardware, self-managed OS) | C. Managed cloud (PaaS + managed DB) |
|---|---|---|---|
| Resources | Existing or new server; virtualisation if available | 4 vCPU / 8 GB typical plan | App service + managed PostgreSQL + managed Redis |
| Operational complexity | High (hardware, power, network, OS, backups) | Medium (OS, Nginx, PostgreSQL, backups) | Lower for infrastructure; higher for vendor configuration |
| Maintenance responsibility | College IT entirely | College IT/developer for the OS and above; provider for hardware | Provider for platform/DB patching; team for the app |
| Persistent processes (workers, Beat) | Yes | Yes | Usually yes (worker services), check plan limits |
| Backup facilities | Must be built (off-site copy needed) | Provider snapshots + own `pg_dump` | Managed point-in-time recovery (verify retention) |
| Security considerations | Campus firewall/NAT, physical security, public exposure via the campus network | Public IP; hardening, firewall, SSH keys, fail2ban | Shared-responsibility model; data-residency settings |
| Data residency | On campus (strongest control) | Choose an India region | Choose an India region; confirm contractual terms |
| Scalability | Limited by hardware | Vertical resize in minutes | Horizontal/vertical, easiest |
| Indicative cost (unverified) | Capex for hardware if none is available; power/network opex | Roughly ₹1,500–5,000 per month for 4 vCPU/8 GB in an India region | Roughly ₹8,000–25,000+ per month for app + managed DB + Redis |
| Fit for AMS | Good if IT has capacity and a reliable uplink | **Best balance for a single-institution deployment** | Good if budget allows and IT capacity is limited |

The previous documentation assumed Hostinger (`docs/07-deployment/HOSTINGER_REQUIREMENTS.md`, AMB-01). Shared-hosting tiers cannot run PostgreSQL, Gunicorn or persistent workers. **Only VPS-class plans qualify.**

---

## 4. Deployment and operations requirements

| Item | Requirement | Prepared by developers | Requires college IT / institution |
|---|---|---|---|
| Environment variables | Complete reference (`docs/deployment/ENVIRONMENT_VARIABLES_REFERENCE.md`) updated for `NOTIFICATION_DISPATCH_MODE`, private storage, token policy | ✔ | Values for production |
| Secrets | `SECRET_KEY`, `MFA_ENCRYPTION_KEY`, `BACKUP_ENCRYPTION_KEY`, DB password, SMTP credentials, metrics token: generated on the server, stored root-readable only (or in a secret manager), never committed | Generation script and checklist | Custody and escrow of the MFA and backup keys (INST-15) |
| HTTPS | TLS certificate, HSTS after confirmation, HTTP→HTTPS redirect | Nginx config | Certificate/DNS validation access |
| Domain & DNS | e.g. `ams.gcoek.ac.in` (to be decided) A/AAAA records; SPF/DKIM/DMARC for mail | Record list | DNS changes (INST-21) |
| Migrations | `migrate --plan` reviewed; backup immediately before; run once per release | Release script | Approval window |
| Static files | `collectstatic`; SPA build served by Nginx with cache headers | ✔ | — |
| Media (evidence) | Private directory outside the web root; served through X-Accel; included in backups | ✔ | Disk quota |
| Process supervision | systemd units (gunicorn, worker, beat/polling, backup timer) with `Restart=on-failure` | Units in `deploy/systemd/` | Server access |
| Worker recovery | Heartbeat file + health endpoint; Beat sweeps or the polling loop recover stuck items | ✔ | Alert recipient |
| Health checks | `/api/v1/health/live/`, `/ready/` wired to monitoring | ✔ | Monitoring tool choice |
| Database backups | Daily encrypted dump + off-host copy; retention per INST-16 | Scripts | Storage location and owner (INST-14) |
| Restore testing | Weekly automated restore into a scratch DB; quarterly manual drill | Scripts + runbook | Witness/sign-off |
| Log rotation | logrotate/journald limits | Config | — |
| Monitoring & alerting | Uptime, 5xx rate, queue depth, backup age, disk usage | Config | Alert contacts |
| Incident response | `docs/operations/INCIDENT_RESPONSE.md` updated with contacts and severity matrix | Draft | Named on-call contacts |
| Security updates | Monthly patch window; dependency updates from the CI audit | Process | OS patching owner |
| Access control | SSH keys only, no root login, named accounts, MFA for admin users in AMS | Hardening checklist | Account provisioning |

---

## 5. Go-live gates (summary)

Production launch requires **all** of the following (full list in the [Definition of Done](AMS_FINAL_DEFINITION_OF_DONE.md)):

1. All P0 gaps closed and verified on PostgreSQL; no open P1 security or integrity gaps.
2. CI green, including PostgreSQL and E2E jobs, for the release commit.
3. Staging deployed with the production topology; E2E suite green on staging.
4. Backup + restore drill passed on staging and repeated within 24 h of go-live on production.
5. Security review completed; dependency scan without high/critical findings; external scan shows no public evidence files.
6. Privacy/legal review memo received; privacy notice published to staff; guardian-contact basis confirmed.
7. UAT signed by each role owner; pilot reconciliation complete.
8. Named operational owners for the server, database, backups, email and AMS administration.
9. Rollback plan rehearsed (restore the previous release + DB restore point).

---

## 6. Developer-preparable vs institution-dependent work

| Developer can prepare now | Requires college IT / administration |
|---|---|
| All R0–R13 engineering | Hosting choice and provisioning (INST-01) |
| Compose/systemd/Nginx configs with TLS placeholders | Domain/subdomain and DNS records (INST-21) |
| Backup/restore scripts and drills on staging-like environments | TLS certificate issuance (INST-22) |
| Monitoring configuration templates | SMTP relay/provider account and credentials (INST-13) |
| Secret-generation script and checklists | Secret custody and escrow (INST-15) |
| Load-test plan and sizing confirmation | Server access policy, firewall rules, VPN (INST-23) |
| Runbooks and training material drafts | Backup storage location and DR ownership (INST-14) |
| — | Authorised administrators and their identities (INST-24) |
| — | Go-live approval (INST-25) |
