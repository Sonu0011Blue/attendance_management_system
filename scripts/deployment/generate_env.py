"""
Creates .env.production with freshly generated secrets. Uses only the Python standard library.

    python scripts/deployment/generate_env.py --domain ams.example.ac.in --email admin@example.ac.in

It never overwrites an existing file: replacing MFA_ENCRYPTION_KEY locks out every authenticator user, and replacing
BACKUP_ENCRYPTION_KEY makes earlier backups unreadable.
"""
import argparse
import base64
import os
import pathlib
import re
import secrets
import sys

ROOT = pathlib.Path(__file__).resolve().parents[2]

TEMPLATE = """# Production settings for docker compose. Never commit or email this file.
# Keep a copy of MFA_ENCRYPTION_KEY and BACKUP_ENCRYPTION_KEY somewhere safe that is NOT this server.
AMS_DOMAIN={domain}
ACME_EMAIL={email}

SECRET_KEY={secret_key}
MFA_ENCRYPTION_KEY={mfa_key}
BACKUP_ENCRYPTION_KEY={backup_key}

POSTGRES_DB=ams_production
POSTGRES_USER=ams_prod_user
POSTGRES_PASSWORD={db_password}

ALLOWED_HOSTS={domain},backend,localhost,127.0.0.1
CORS_ALLOWED_ORIGINS=https://{domain}
CSRF_TRUSTED_ORIGINS=https://{domain}
SECURE_SSL_REDIRECT=True

# The public address(es) your campus uses on the internet, comma separated (CIDR allowed). Everyone on campus Wi-Fi shares
# it, so without this only about 10 people per 15 minutes can request a login code from there.
CAMPUS_NETWORKS=

# Fill these in from your mail provider, then run: manage.py send_test_email --to you@example.ac.in
EMAIL_PROVIDER=smtp
EMAIL_HOST=smtp.resend.com
EMAIL_PORT=587
EMAIL_USE_TLS=True
EMAIL_HOST_USER=resend
EMAIL_HOST_PASSWORD=
DEFAULT_FROM_EMAIL=College Attendance Cell <ams-alerts@{mail_domain}>

# A folder on ANOTHER machine (mounted network share or synced drive). Backups are copied and verified there nightly.
BACKUP_OFFSITE_DIR=
"""


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--domain', required=True)
    parser.add_argument('--email', default='', help="Contact address for certificate expiry notices")
    parser.add_argument('--output', default=str(ROOT / '.env.production'))
    args = parser.parse_args()
    if not re.fullmatch(r'(?!-)[a-z0-9-]+(\.[a-z0-9-]+)+', args.domain):
        sys.exit(f"Not a valid domain name: {args.domain}")

    content = TEMPLATE.format(
        domain=args.domain,
        email=args.email,
        mail_domain=args.domain.split('.', 1)[1],
        secret_key=secrets.token_urlsafe(64),
        mfa_key=base64.urlsafe_b64encode(os.urandom(32)).decode(),
        backup_key=secrets.token_urlsafe(48),
        db_password=secrets.token_urlsafe(32),
    )
    try:
        handle = os.open(args.output, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    except FileExistsError:
        sys.exit(f"{args.output} already exists. Not overwriting it: its keys may already protect real data.")
    with os.fdopen(handle, 'w', encoding='utf-8', newline='\n') as stream:
        stream.write(content)
    print(f"Created {args.output}. Next: fill in EMAIL_HOST_PASSWORD, CAMPUS_NETWORKS and BACKUP_OFFSITE_DIR, and copy the keys somewhere safe.")


if __name__ == '__main__':
    main()
