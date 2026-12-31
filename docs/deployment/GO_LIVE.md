# Going live

One Linux server with Docker, serving the Django backend over HTTPS. The PHP backend is optional and not needed.
Commands run from the project folder. Allow half a day, plus a pilot before real use.

## 1. What you need first

| Item | Who usually has it |
|---|---|
| A server: 4 CPU cores, 8 GB memory, 80 GB disk, Docker with Compose 2.24 or newer, Node 20 | IT cell |
| A name such as `ams.example.ac.in` pointing to the server, with ports 80 and 443 open | Whoever manages the college's DNS and firewall |
| A mailbox or mail service allowed to send as the college | IT cell |
| The public internet address of the campus network | IT cell |
| A folder on **another** machine for backups, mounted on the server | IT cell |

## 2. Settings and secrets

```bash
python3 scripts/deployment/generate_env.py --domain ams.example.ac.in --email it@example.ac.in
```

This writes `.env.production` with new random keys. Open it and fill in:

- `EMAIL_HOST`, `EMAIL_HOST_USER`, `EMAIL_HOST_PASSWORD`, `DEFAULT_FROM_EMAIL`: from the mail provider.
- `CAMPUS_NETWORKS`: the campus's public address. **Without it, only about 10 people per 15 minutes can request a sign-in code from campus.**
- `BACKUP_OFFSITE_DIR`: the folder on the other machine. On Linux, user id 1001 must be able to write to it.

Keep copies of `MFA_ENCRYPTION_KEY` and `BACKUP_ENCRYPTION_KEY` in a safe place that is not this server. Without the backup key,
the backups cannot be read. Never commit or email this file.

If the campus network uses addresses from 172.16 to 172.31 internally, and the server is on campus, also set `TRUSTED_PROXIES` to the
exact Docker subnet. Otherwise all users look like one address.

Shorthand used below:

```bash
alias ams='docker compose --env-file .env.production -f docker-compose.staging.yml -f docker-compose.https.yml'
```

## 3. Certificate

**College certificate:** save it as `deploy/certs/fullchain.pem` and `deploy/certs/privkey.pem`.

**Let's Encrypt (free):** before the first start, while port 80 is unused:

```bash
ams run --rm -p 80:80 certbot certonly --standalone -d ams.example.ac.in --email it@example.ac.in --agree-tos --no-eff-email \
  --deploy-hook "cp -L /etc/letsencrypt/live/ams.example.ac.in/fullchain.pem /etc/letsencrypt/live/ams.example.ac.in/privkey.pem /certs/"
```

Renew weekly from cron (it does nothing until renewal is due):

```bash
ams run --rm certbot && ams exec nginx nginx -s reload
```

HTTPS was tested with a self-signed certificate. The Let's Encrypt commands need a real domain and have not been run yet.

## 4. Start

```bash
(cd frontend && npm ci && npm run build)
ams up -d --build
ams ps
```

`release` should show "Exited (0)"; `db`, `redis`, `backend` and `notification-worker` should become healthy.

Create the academic year and the first administrator:

```bash
ams exec backend python manage.py setup_college --year 2026-2027 --admin-email head.it@example.ac.in --admin-name "Full Name"
ams exec backend python manage.py send_test_email --to head.it@example.ac.in
```

Check that the test message arrived, then sign in at `https://ams.example.ac.in`.

## 5. College data

In **Data Upload Centre**, download each template, fill it in and import in this order:

1. Departments
2. Divisions
3. Subjects
4. Faculty
5. Students
6. Timetable (rooms are created from it)

The preview shows exactly what will happen and which rows have problems. Class names such as "Division A" often repeat, so keep the
department and semester columns filled in.

Then:

7. **Academic Structure:** add the year's holidays.
8. **Users & RBAC Roles:** give the HOD, principal and office accounts their roles. A file can only create teachers.
9. **Master Timetable → Create lectures:** choose the last teaching day of the *semester*. Teachers cannot mark attendance until this is done.

## 6. Checks before anyone relies on it

- [ ] `https://` shows no browser warning, and `http://` redirects to it.
- [ ] A teacher, an HOD and the principal can each sign in from campus Wi-Fi.
- [ ] A teacher marks one lecture; the HOD sees it.
- [ ] A new backup is in the folder on the other machine.
- [ ] A restore was done on a separate machine or database (next section).
- [ ] Someone other than the author has reviewed the code.
- [ ] Two weeks of pilot with two or three classes, alongside the existing registers, with matching results.

## 7. Backups and restore

An encrypted backup of the database and uploaded files is made at 02:00, kept 14 days and copied to the other machine. A failure is
retried twice, then again the next night. Look for errors weekly:

```bash
ams logs backup-scheduler --since 168h | grep -iE "error|completed"
```

Practise this once a term. It restores into a separate, empty database and does not touch the live one:

```bash
ams exec db sh -c 'createdb -U "$POSTGRES_USER" restore_check'
ams exec backup-scheduler ls /offsite
ams exec backup-scheduler python manage.py restore_database --target-db restore_check --input-file /offsite/ams_pg_FILE.dump.enc
ams exec backup-scheduler python manage.py restore_database --media-dir /tmp/media --input-file /offsite/ams_media_FILE.tar.gz.enc
ams exec db sh -c 'psql -U "$POSTGRES_USER" -d restore_check -c "select count(*) from attendance_attendancerecord"'
ams exec db sh -c 'dropdb -U "$POSTGRES_USER" restore_check'
```

To recover the live system, stop everything except the database, restore onto the live database with `--allow-overwrite`, and start again.

## 8. Updates

```bash
ams exec backup-scheduler python manage.py run_backup_schedule --run-once --include-media --output-dir /app/backups/
git pull
(cd frontend && npm ci && npm run build)
ams up -d --build
```

## 9. Capacity

Measured on a laptop with other programs running, 3,295 students and 236,820 attendance records: 50 teachers submitting at the same
moment while four dashboards refreshed had no failures, typically 4 seconds and at worst 9. One submission alone takes about 0.3 seconds.
Repeat the measurement on the real server.

## 10. If something is wrong

| Symptom | Look at |
|---|---|
| No sign-in codes | `send_test_email`, then `ams logs backend` |
| "Too many requests from your IP address" on campus | `CAMPUS_NETWORKS` |
| Teachers see no lectures | Were lectures created for these dates (step 5.9)? |
| Warnings not arriving | `ams logs notification-worker`. They wait and are sent when mail works again. |
