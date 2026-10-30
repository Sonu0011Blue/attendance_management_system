from rest_framework import serializers
from .models import User

class DepartmentBriefSerializer(serializers.Serializer):
    id = serializers.IntegerField(read_only=True)
    name = serializers.CharField(read_only=True)
    code = serializers.CharField(read_only=True)

class UserSerializer(serializers.ModelSerializer):
    department_details = DepartmentBriefSerializer(source='department', read_only=True)
    institution_details = serializers.SerializerMethodField()
    mfa_enabled = serializers.SerializerMethodField()
    has_usable_password = serializers.SerializerMethodField()
    email_verified = serializers.BooleanField(default=True, read_only=True)

    class Meta:
        model = User
        fields = [
            'id', 'email', 'full_name', 'role', 'department', 'department_details',
            'institution', 'institution_details', 'phone_number', 'is_active',
            'created_at', 'mfa_enabled', 'has_usable_password',
            'last_password_changed_at', 'last_login', 'email_verified'
        ]
        read_only_fields = ['id', 'email', 'role', 'department', 'institution', 'created_at', 'last_login']

    def get_mfa_enabled(self, obj) -> bool:
        profile = getattr(obj, 'mfa_profile', None)
        return bool(profile and profile.is_enabled)

    def get_institution_details(self, obj):
        inst = getattr(obj, 'institution', None)
        if not inst:
            dept = getattr(obj, 'department', None)
            inst = getattr(dept, 'institution', None) if dept else None
        if inst:
            return {
                'id': inst.id,
                'name': inst.name,
                'code': inst.code,
                'short_name': getattr(inst, 'short_name', inst.code),
                'app_display_name': getattr(inst, 'app_display_name', 'GCOEK AMS'),
                'status_badge': getattr(inst, 'status_badge', 'AUTONOMOUS'),
                'logo_url': getattr(inst, 'logo_url', None),
            }
        return {
            'id': 1,
            'name': 'Government College of Engineering, Kolhapur',
            'code': 'GCOEK',
            'short_name': 'GCOEK',
            'app_display_name': 'GCOEK AMS',
            'status_badge': 'AUTONOMOUS',
            'logo_url': None,
        }

    def get_has_usable_password(self, obj) -> bool:
        return obj.has_usable_password()

class UserProfileUpdateSerializer(serializers.Serializer):
    full_name = serializers.CharField(max_length=255, required=False)
    phone_number = serializers.CharField(max_length=20, required=False, allow_blank=True)

    def validate_full_name(self, value):
        v = value.strip()
        if not v:
            raise serializers.ValidationError("Full name cannot be blank.")
        return v

class PasswordChangeVerifyOTPSerializer(serializers.Serializer):
    otp = serializers.CharField(max_length=10)

    def validate_otp(self, value):
        v = value.strip()
        if not v.isdigit() or len(v) != 6:
            raise serializers.ValidationError("Verification code must be 6 numeric digits.")
        return v

class PasswordChangeConfirmSerializer(serializers.Serializer):
    ticket = serializers.CharField(max_length=64, required=False, allow_blank=True)
    otp = serializers.CharField(max_length=10, required=False, allow_blank=True)
    new_password = serializers.CharField(min_length=8, write_only=True)
    confirm_password = serializers.CharField(min_length=8, write_only=True)

    def validate(self, data):
        if not data.get('ticket') and not data.get('otp'):
            raise serializers.ValidationError("Either a verified password ticket or verification OTP is required.")
        if data['new_password'] != data['confirm_password']:
            raise serializers.ValidationError({"confirm_password": "Passwords do not match."})
        pwd = data['new_password']
        if not any(c.isupper() for c in pwd) or not any(c.islower() for c in pwd) or not any(c.isdigit() or not c.isalnum() for c in pwd):
            raise serializers.ValidationError({
                "new_password": "Password must contain uppercase, lowercase, and at least one number or symbol."
            })
        return data

class MFARecoveryVerifyOTPSerializer(serializers.Serializer):
    otp = serializers.CharField(max_length=10)

    def validate_otp(self, value):
        v = value.strip()
        if not v.isdigit() or len(v) != 6:
            raise serializers.ValidationError("Recovery code must be 6 numeric digits.")
        return v

class MFAReplaceStartSerializer(serializers.Serializer):
    current_code = serializers.CharField(max_length=10, required=False, allow_blank=True)
    recovery_code = serializers.CharField(max_length=20, required=False, allow_blank=True)
    recovery_ticket = serializers.CharField(max_length=64, required=False, allow_blank=True)

    def validate(self, data):
        if not data.get('current_code') and not data.get('recovery_code') and not data.get('recovery_ticket'):
            raise serializers.ValidationError("Verification of existing authenticator or recovery ticket required.")
        return data

class OTPRequestSerializer(serializers.Serializer):
    email = serializers.EmailField()

    def validate_email(self, value):
        return value.strip().lower()

class OTPVerifySerializer(serializers.Serializer):
    email = serializers.EmailField()
    otp = serializers.CharField(max_length=10)

    def validate_email(self, value):
        return value.strip().lower()

class MFAStatusSerializer(serializers.Serializer):
    is_enabled = serializers.BooleanField()
    has_pending = serializers.BooleanField()
    recovery_codes_remaining = serializers.IntegerField()

class MFAEnrollConfirmSerializer(serializers.Serializer):
    code = serializers.CharField(max_length=10)

class MFADisableSerializer(serializers.Serializer):
    code = serializers.CharField(max_length=10, required=False, allow_blank=True)
    recovery_code = serializers.CharField(max_length=20, required=False, allow_blank=True)
    recovery_ticket = serializers.CharField(max_length=64, required=False, allow_blank=True)

    def validate(self, data):
        if not data.get('code') and not data.get('recovery_code') and not data.get('recovery_ticket'):
            raise serializers.ValidationError("An authenticator code, recovery code, or verified recovery ticket is required to disable MFA.")
        return data

class MFALoginVerifySerializer(serializers.Serializer):
    mfa_ticket = serializers.CharField(max_length=64)
    code = serializers.CharField(max_length=10, required=False, allow_blank=True)
    recovery_code = serializers.CharField(max_length=20, required=False, allow_blank=True)

    def validate(self, data):
        if not data.get('code') and not data.get('recovery_code'):
            raise serializers.ValidationError("Either an authenticator code or a recovery code is required.")
        return data

class AuthenticatorLoginStartSerializer(serializers.Serializer):
    email = serializers.EmailField()
    password = serializers.CharField(write_only=True, style={'input_type': 'password'}, trim_whitespace=False)

    def validate_email(self, value):
        return value.strip().lower()

