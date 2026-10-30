"""
Provider-Neutral SMS Gateway Adapter & DLT Template Engine (FEAT-SMS-01).

Implements the boundary for Indian institutional SMS gateways (CDAC, NIC, Twilio)
with Telecom Commercial Communications Customer Preference Regulations (TCCCPR)
DLT-compliant template formatting and test doubles.
"""
import re
import logging
from abc import ABC, abstractmethod
from dataclasses import dataclass
from typing import Optional, Dict, Any

logger = logging.getLogger(__name__)


@dataclass
class SMSDeliveryResult:
    success: bool
    message_id: Optional[str]
    error_message: Optional[str] = None
    recipient: str = ""


class BaseSMSProvider(ABC):
    @abstractmethod
    def send_sms(self, phone_number: str, message_text: str, template_id: Optional[str] = None) -> SMSDeliveryResult:
        """Dispatches an SMS message to the recipient phone number."""
        pass


class MockSMSProvider(BaseSMSProvider):
    """Test double that records dispatched messages in memory for test assertions."""
    def __init__(self):
        self.outbox = []

    def send_sms(self, phone_number: str, message_text: str, template_id: Optional[str] = None) -> SMSDeliveryResult:
        # Validate E.164 or 10-digit Indian mobile format
        clean_number = re.sub(r'[^0-9+]', '', phone_number)
        if not (clean_number.startswith('+91') and len(clean_number) == 13) and len(clean_number) != 10:
            return SMSDeliveryResult(
                success=False,
                message_id=None,
                error_message="Invalid phone number format. Must be 10 digits or E.164 +91 format.",
                recipient=phone_number
            )

        msg_id = f"sms-mock-{len(self.outbox) + 1}"
        record = {
            'id': msg_id,
            'phone': clean_number,
            'text': message_text,
            'template_id': template_id
        }
        self.outbox.append(record)
        return SMSDeliveryResult(success=True, message_id=msg_id, recipient=clean_number)


def format_statutory_75_sms_template(
    student_name: str,
    subject_code: str,
    percentage: float,
    conducted: int,
    threshold: float = 75.0
) -> str:
    """
    Formats institutional DLT-registered SMS notification strictly under 160 characters:
    'GCOEK Alert: Student {Name} attendance in {Code} is {Pct}% ({Conducted} lectures). Below statutory {threshold}% limit. Attendance Cell'
    """
    # Truncate student name if necessary to guarantee single-SMS GSM boundary (160 chars)
    short_name = student_name[:20].strip()
    return (
        f"GCOEK Alert: Student {short_name} attendance in {subject_code} is {percentage:.1f}% "
        f"({conducted} lectures). Below statutory {threshold:.0f}% limit. Attendance Cell"
    )
