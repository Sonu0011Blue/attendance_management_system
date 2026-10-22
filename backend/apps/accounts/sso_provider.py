"""
Provider-Neutral Single Sign-On (SSO) & Identity Federation Boundary (PROD-03).

Provides integration contracts for OpenID Connect, Google Workspace for Education,
and Microsoft Entra ID without hardcoding external institutional secrets.
"""
from abc import ABC, abstractmethod
from dataclasses import dataclass
from typing import Optional, Dict, Any
import urllib.parse


@dataclass
class SSOUserInfo:
    email: str
    full_name: str
    provider_user_id: str
    department_hint: Optional[str] = None
    role_hint: Optional[str] = None


class BaseSSOProvider(ABC):
    """Abstract boundary for institutional identity providers."""

    @abstractmethod
    def get_authorization_url(self, redirect_uri: str, state: str) -> str:
        """Returns the login redirect URL for the identity provider."""
        pass

    @abstractmethod
    def exchange_code_for_user_info(self, code: str, redirect_uri: str) -> SSOUserInfo:
        """Exchanges authorization code for verified user identity."""
        pass


class MockSSOProvider(BaseSSOProvider):
    """Test double for local and automated testing without network access."""

    def __init__(self, mock_email: str = "faculty.sso@gcoek.ac.in", mock_name: str = "Dr. SSO Faculty"):
        self.mock_email = mock_email
        self.mock_name = mock_name

    def get_authorization_url(self, redirect_uri: str, state: str) -> str:
        params = urllib.parse.urlencode({
            'client_id': 'mock-ams-client-id',
            'redirect_uri': redirect_uri,
            'state': state,
            'response_type': 'code',
            'scope': 'openid email profile'
        })
        return f"https://auth.gcoek.ac.in/oauth2/authorize?{params}"

    def exchange_code_for_user_info(self, code: str, redirect_uri: str) -> SSOUserInfo:
        if code == "invalid_code":
            raise ValueError("Invalid SSO authorization code.")
        return SSOUserInfo(
            email=self.mock_email,
            full_name=self.mock_name,
            provider_user_id="sso-user-sub-10029",
            role_hint="FACULTY"
        )
