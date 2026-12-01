import hashlib
import secrets
from datetime import timedelta
from django.conf import settings
from django.db import models
from django.contrib.auth.models import AbstractBaseUser, PermissionsMixin, BaseUserManager
from django.utils import timezone
from apps.common.models import TimeStampedModel

class UserManager(BaseUserManager):
    def create_user(self, email, full_name, role='FACULTY', password=None, **extra_fields):
        if not email:
            raise ValueError('Email address is mandatory for user accounts.')
        email = self.normalize_email(email).lower()
        user = self.model(email=email, full_name=full_name, role=role, **extra_fields)
        if password:
            user.set_password(password)
        else:
            user.set_unusable_password()
        user.save(using=self._db)
        return user

    def create_superuser(self, email, full_name='System Administrator', password=None, **extra_fields):
        extra_fields.setdefault('is_staff', True)
        extra_fields.setdefault('is_superuser', True)
        extra_fields.setdefault('role', 'ADMIN')
        if not password:
            raise ValueError('Superuser requires a non-empty password.')
        return self.create_user(email, full_name, password=password, **extra_fields)

class User(AbstractBaseUser, PermissionsMixin, TimeStampedModel):
    ROLE_CHOICES = [
        ('PLATFORM_ADMIN', 'Platform Administrator'),
        ('ADMIN', 'Institution Administrator'),
        ('HOD', 'Head of Department'),
        ('FACULTY', 'Teaching Faculty'),
        ('PRINCIPAL', 'Principal'),
        ('INSTITUTE_OFFICE', 'Institute Office'),
    ]

    institution = models.ForeignKey(
        'institutions.Institution',
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name='users',
        help_text="Institutional affiliation. Null for global Platform Administrators."
    )
    email = models.EmailField(unique=True, db_index=True)
    full_name = models.CharField(max_length=255)
    role = models.CharField(max_length=20, choices=ROLE_CHOICES, default='FACULTY', db_index=True)
    department = models.ForeignKey(
        'academics.Department',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='staff_members'
    )
    phone_number = models.CharField(max_length=20, blank=True)
    last_password_changed_at = models.DateTimeField(null=True, blank=True, help_text="Timestamp of last password change")
    is_active = models.BooleanField(default=True)
    is_staff = models.BooleanField(default=False)

    objects = UserManager()

    USERNAME_FIELD = 'email'
    REQUIRED_FIELDS = ['full_name']

    class Meta:
        verbose_name = 'User'
        verbose_name_plural = 'Users'
        ordering = ['full_name']

    def __str__(self):
        return f"{self.full_name} ({self.role} - {self.email})"

    def clean(self):
        super().clean()
        if self.email:
            self.email = self.email.strip().lower()

    def save(self, *args, **kwargs):
        if self.email:
            self.email = self.email.strip().lower()
        super().save(*args, **kwargs)

    @property
    def is_admin(self):
        return self.role == 'ADMIN' or self.is_superuser

    @property
    def is_hod(self):
        return self.role == 'HOD'

    @property
    def is_faculty(self):
        return self.role == 'FACULTY'

    @property
    def is_principal(self):
        return self.role == 'PRINCIPAL'

    @property
    def is_office(self):
        return self.role == 'INSTITUTE_OFFICE'

class EmailOTP(models.Model):
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='otps')
    purpose = models.CharField(max_length=30, default='LOGIN', db_index=True)
    otp_hash = models.CharField(max_length=128)
    salt = models.CharField(max_length=32)
    attempts_remaining = models.PositiveSmallIntegerField(default=3)
    is_used = models.BooleanField(default=False)
    expires_at = models.DateTimeField(db_index=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-created_at']

    @classmethod
    def create_for_user(cls, user, lifespan_minutes=10, purpose='LOGIN'):
        # Invalidate any pending OTPs for this user and purpose
        cls.objects.filter(user=user, purpose=purpose, is_used=False).update(is_used=True)

        # Generate cryptographically secure 6-digit number, or use DEV_STATIC_OTP in development
        static_otp = getattr(settings, 'DEV_STATIC_OTP', None)
        if getattr(settings, 'DEBUG', False) and static_otp:
            plain_otp = str(static_otp)
        else:
            digits = "0123456789"
            plain_otp = "".join(secrets.choice(digits) for _ in range(6))

        salt = secrets.token_hex(16)
        salted_val = f"{salt}:{plain_otp}".encode('utf-8')
        otp_hash = hashlib.sha256(salted_val).hexdigest()

        expires_at = timezone.now() + timedelta(minutes=lifespan_minutes)

        cls.objects.create(
            user=user,
            purpose=purpose,
            otp_hash=otp_hash,
            salt=salt,
            attempts_remaining=3,
            is_used=False,
            expires_at=expires_at
        )
        return plain_otp

    def verify(self, candidate_otp: str) -> bool:
        from django.db import transaction
        with transaction.atomic():
            locked = EmailOTP.objects.select_for_update().get(pk=self.pk)
            if locked.is_used:
                self.is_used = True
                return False
            if timezone.now() > locked.expires_at:
                locked.is_used = True
                locked.save(update_fields=['is_used'])
                self.is_used = True
                return False
            if locked.attempts_remaining <= 0:
                locked.is_used = True
                locked.save(update_fields=['is_used'])
                self.is_used = True
                return False

            salted_val = f"{locked.salt}:{candidate_otp}".encode('utf-8')
            candidate_hash = hashlib.sha256(salted_val).hexdigest()

            if secrets.compare_digest(locked.otp_hash, candidate_hash):
                locked.is_used = True
                locked.save(update_fields=['is_used'])
                self.is_used = True
                return True
            else:
                locked.attempts_remaining -= 1
                if locked.attempts_remaining == 0:
                    locked.is_used = True
                locked.save(update_fields=['attempts_remaining', 'is_used'])
                self.attempts_remaining = locked.attempts_remaining
                self.is_used = locked.is_used
                return False

class UserToken(models.Model):
    key = models.CharField(max_length=64, primary_key=True)
    key_hash = models.CharField(max_length=64, unique=True, null=True, blank=True, db_index=True)
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='auth_tokens')
    created_at = models.DateTimeField(auto_now_add=True)
    last_used_at = models.DateTimeField(null=True, blank=True)
    expires_at = models.DateTimeField(db_index=True)

    @staticmethod
    def hash_token(raw_token: str) -> str:
        return hashlib.sha256((raw_token or '').encode('utf-8')).hexdigest()

    @classmethod
    def generate(cls, user, lifespan_days=30):
        raw_key = secrets.token_hex(32)
        digest = cls.hash_token(raw_key)
        now = timezone.now()
        expires_at = now + timedelta(days=lifespan_days)
        token_obj = cls.objects.create(key=digest, key_hash=digest, user=user, last_used_at=now, expires_at=expires_at)
        # Expose plaintext token only in memory at creation time; DB persists only SHA-256 digest.
        token_obj.key = raw_key
        return token_obj

    @classmethod
    def get_by_raw_token(cls, raw_token: str):
        if not raw_token:
            raise cls.DoesNotExist()
        digest = cls.hash_token(raw_token)
        token_obj = cls.objects.select_related('user').filter(
            models.Q(key_hash=digest) | models.Q(key=digest)
        ).first()
        if token_obj is None:
            raise cls.DoesNotExist()
        return token_obj

    def is_valid(self):
        from django.conf import settings
        now = timezone.now()
        if now >= self.expires_at:
            return False
        idle_hours = getattr(settings, 'TOKEN_IDLE_TIMEOUT_HOURS', 168)
        if self.last_used_at and (now - self.last_used_at) > timedelta(hours=idle_hours):
            return False
        return True

class OTPRateLimit(models.Model):
    identifier = models.CharField(max_length=255, db_index=True)
    requested_at = models.DateTimeField(auto_now_add=True, db_index=True)

    @classmethod
    def check_and_record(cls, identifier: str, limit: int = 3, window_minutes: int = 15) -> bool:
        """
        Returns True if under rate limit and records request; returns False if rate limit exceeded.
        """
        cutoff = timezone.now() - timedelta(minutes=window_minutes)
        # Clean older records
        cls.objects.filter(identifier=identifier, requested_at__lt=cutoff).delete()
        count = cls.objects.filter(identifier=identifier, requested_at__gte=cutoff).count()
        if count >= limit:
            return False
        cls.objects.create(identifier=identifier)
        return True


class UserMFA(TimeStampedModel):
    user = models.OneToOneField(User, on_delete=models.CASCADE, related_name='mfa_profile')
    is_enabled = models.BooleanField(default=False, db_index=True)
    encrypted_secret = models.TextField(blank=True)
    pending_secret = models.TextField(null=True, blank=True)
    pending_created_at = models.DateTimeField(null=True, blank=True)
    last_used_timestamp = models.BigIntegerField(default=0)
    failed_attempts = models.PositiveSmallIntegerField(default=0)
    locked_until = models.DateTimeField(null=True, blank=True)

    class Meta:
        verbose_name = 'User MFA Profile'
        verbose_name_plural = 'User MFA Profiles'

    def __str__(self):
        status = 'Enabled' if self.is_enabled else 'Disabled'
        return f"MFA ({status}) - {self.user.email}"

    def get_secret(self) -> str:
        if not self.encrypted_secret:
            return ""
        from .crypto import decrypt_mfa_secret
        return decrypt_mfa_secret(self.encrypted_secret)

    def set_secret(self, raw_secret: str):
        from .crypto import encrypt_mfa_secret
        self.encrypted_secret = encrypt_mfa_secret(raw_secret)

    def get_pending_secret(self) -> str:
        if not self.pending_secret:
            return ""
        from .crypto import decrypt_mfa_secret
        return decrypt_mfa_secret(self.pending_secret)

    def set_pending_secret(self, raw_secret: str):
        from .crypto import encrypt_mfa_secret
        self.pending_secret = encrypt_mfa_secret(raw_secret)
        self.pending_created_at = timezone.now()

    def clear_pending(self):
        self.pending_secret = None
        self.pending_created_at = None

    def is_pending_expired(self, lifespan_minutes: int = 15) -> bool:
        if not self.pending_secret or not self.pending_created_at:
            return True
        return timezone.now() > self.pending_created_at + timedelta(minutes=lifespan_minutes)

    def is_locked(self) -> bool:
        if not self.locked_until:
            return False
        if timezone.now() > self.locked_until:
            self.locked_until = None
            self.failed_attempts = 0
            self.save(update_fields=['locked_until', 'failed_attempts'])
            return False
        return True

    def record_failure(self, max_attempts: int = 5, lock_minutes: int = 15):
        self.failed_attempts += 1
        if self.failed_attempts >= max_attempts:
            self.locked_until = timezone.now() + timedelta(minutes=lock_minutes)
        self.save(update_fields=['failed_attempts', 'locked_until', 'updated_at'])

    def record_success(self, step: int):
        self.failed_attempts = 0
        self.locked_until = None
        self.last_used_timestamp = step
        self.save(update_fields=['failed_attempts', 'locked_until', 'last_used_timestamp', 'updated_at'])


class MFARecoveryCode(models.Model):
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='mfa_recovery_codes')
    salt = models.CharField(max_length=32)
    code_hash = models.CharField(max_length=64, db_index=True)
    is_used = models.BooleanField(default=False)
    used_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['created_at']
        verbose_name = 'MFA Recovery Code'
        verbose_name_plural = 'MFA Recovery Codes'

    def verify_and_consume(self, candidate_code: str) -> bool:
        if self.is_used:
            return False
        from .crypto import verify_recovery_code
        if verify_recovery_code(candidate_code, self.salt, self.code_hash):
            updated = MFARecoveryCode.objects.filter(id=self.id, is_used=False).update(
                is_used=True, used_at=timezone.now()
            )
            if updated > 0:
                self.is_used = True
                return True
        return False


class MFALoginChallenge(models.Model):
    ticket = models.CharField(max_length=64, primary_key=True)
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='mfa_challenges')
    expires_at = models.DateTimeField(db_index=True)
    is_used = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-created_at']

    @classmethod
    def create_for_user(cls, user, lifespan_minutes=5) -> str:
        cls.objects.filter(user=user, is_used=False).update(is_used=True)
        ticket = secrets.token_urlsafe(32)
        expires_at = timezone.now() + timedelta(minutes=lifespan_minutes)
        cls.objects.create(ticket=ticket, user=user, expires_at=expires_at, is_used=False)
        return ticket

    def is_valid(self) -> bool:
        if self.is_used:
            return False
        return timezone.now() < self.expires_at

    def consume(self) -> bool:
        updated = MFALoginChallenge.objects.filter(ticket=self.ticket, is_used=False).update(is_used=True)
        if updated > 0:
            self.is_used = True
            return True
        return False


class SecurityActionTicket(TimeStampedModel):
    ticket = models.CharField(max_length=64, primary_key=True)
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='security_action_tickets')
    action = models.CharField(max_length=50, db_index=True)
    expires_at = models.DateTimeField(db_index=True)
    is_used = models.BooleanField(default=False)
    metadata = models.JSONField(default=dict, blank=True)

    class Meta:
        ordering = ['-created_at']
        verbose_name = 'Security Action Ticket'
        verbose_name_plural = 'Security Action Tickets'

    @classmethod
    def create_for_user(cls, user, action: str, lifespan_minutes: int = 10, metadata: dict = None) -> str:
        cls.objects.filter(user=user, action=action, is_used=False).update(is_used=True)
        ticket = secrets.token_urlsafe(32)
        expires_at = timezone.now() + timedelta(minutes=lifespan_minutes)
        cls.objects.create(
            ticket=ticket,
            user=user,
            action=action,
            expires_at=expires_at,
            metadata=metadata or {},
            is_used=False
        )
        return ticket

    def is_valid(self) -> bool:
        if self.is_used:
            return False
        return timezone.now() < self.expires_at

    def consume(self) -> bool:
        updated = SecurityActionTicket.objects.filter(ticket=self.ticket, is_used=False).update(is_used=True)
        if updated > 0:
            self.is_used = True
            return True
        return False


