from rest_framework import serializers
from .models import User

class DepartmentBriefSerializer(serializers.Serializer):
    id = serializers.IntegerField(read_only=True)
    name = serializers.CharField(read_only=True)
    code = serializers.CharField(read_only=True)

class UserSerializer(serializers.ModelSerializer):
    department_details = DepartmentBriefSerializer(source='department', read_only=True)
    mfa_enabled = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = ['id', 'email', 'full_name', 'role', 'department', 'department_details', 'phone_number', 'is_active', 'created_at', 'mfa_enabled']
        read_only_fields = ['id', 'created_at']

    def get_mfa_enabled(self, obj) -> bool:
        profile = getattr(obj, 'mfa_profile', None)
        return bool(profile and profile.is_enabled)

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

    def validate(self, data):
        if not data.get('code') and not data.get('recovery_code'):
            raise serializers.ValidationError("Either an authenticator code or a recovery code is required to disable MFA.")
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

