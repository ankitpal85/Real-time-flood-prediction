"""
Multi-Channel External Alert Dispatcher (Twilio SMS, Twilio WhatsApp, SMTP Email).
Reads optional credentials from .env and dispatches non-blocking background notifications
so browser-closed users still receive evacuation & SOS alerts on their phone/email.
"""

import os
import logging
import smtplib
import threading
from email.message import EmailMessage
from typing import List, Dict, Any
import requests

try:
    from dotenv import load_dotenv
    load_dotenv()
except Exception:
    pass

logger = logging.getLogger(__name__)
_msg_session = requests.Session()


def get_channel_status() -> Dict[str, bool]:
    """Reports which external notification channels have credentials configured in .env."""
    twilio_ready = bool(os.getenv("TWILIO_ACCOUNT_SID") and os.getenv("TWILIO_AUTH_TOKEN"))
    return {
        "sms_configured": twilio_ready and bool(os.getenv("TWILIO_SMS_FROM")),
        "whatsapp_configured": twilio_ready and bool(os.getenv("TWILIO_WHATSAPP_FROM")),
        "email_configured": bool(os.getenv("SMTP_HOST") and os.getenv("SMTP_USER") and os.getenv("SMTP_PASSWORD")),
    }


def _normalize_phone(phone: str) -> str:
    cleaned = "".join(ch for ch in (phone or "").strip() if ch.isdigit() or ch == "+")
    if not cleaned:
        return ""
    if not cleaned.startswith("+"):
        # Default India (+91) for 10-digit local numbers
        if len(cleaned) == 10:
            return f"+91{cleaned}"
        return f"+{cleaned}"
    return cleaned


def _send_email(to_email: str, subject: str, body: str) -> bool:
    host = os.getenv("SMTP_HOST", "")
    port = int(os.getenv("SMTP_PORT", "587") or 587)
    user = os.getenv("SMTP_USER", "")
    password = os.getenv("SMTP_PASSWORD", "")
    sender = os.getenv("SMTP_FROM", user)
    if not (host and user and password and to_email):
        return False

    try:
        msg = EmailMessage()
        msg["Subject"] = subject
        msg["From"] = sender
        msg["To"] = to_email
        msg.set_content(body)

        with smtplib.SMTP(host, port, timeout=6) as server:
            server.starttls()
            server.login(user, password)
            server.send_message(msg)
        return True
    except Exception as exc:
        logger.warning("SMTP email failed for %s: %s", to_email, exc)
        return False


def _send_twilio(to_number: str, from_number: str, body: str) -> bool:
    sid = os.getenv("TWILIO_ACCOUNT_SID", "")
    token = os.getenv("TWILIO_AUTH_TOKEN", "")
    if not (sid and token and from_number and to_number):
        return False

    url = f"https://api.twilio.com/2010-04-01/Accounts/{sid}/Messages.json"
    try:
        resp = _msg_session.post(
            url,
            data={"From": from_number, "To": to_number, "Body": body},
            auth=(sid, token),
            timeout=5,
        )
        return resp.status_code in (200, 201)
    except Exception as exc:
        logger.warning("Twilio send failed for %s: %s", to_number, exc)
        return False


def _dispatch_worker(recipients: List[Dict[str, Any]], subject: str, body: str) -> None:
    status = get_channel_status()
    sms_from = os.getenv("TWILIO_SMS_FROM", "")
    wa_from = os.getenv("TWILIO_WHATSAPP_FROM", "")

    for user in recipients:
        email = (user.get("email") or "").strip()
        phone = _normalize_phone(user.get("phone") or "")

        if status["email_configured"] and email:
            _send_email(email, subject, body)
        if status["sms_configured"] and phone:
            _send_twilio(phone, sms_from, body)
        if status["whatsapp_configured"] and phone:
            wa_to = phone if phone.startswith("whatsapp:") else f"whatsapp:{phone}"
            wa_sender = wa_from if wa_from.startswith("whatsapp:") else f"whatsapp:{wa_from}"
            _send_twilio(wa_to, wa_sender, body)


def dispatch_external_notifications(
    recipients: List[Dict[str, Any]],
    subject: str,
    body: str,
    async_send: bool = True,
) -> Dict[str, Any]:
    """
    Queues SMS, WhatsApp, and Email alerts for matching users who have phone/email.
    Never blocks the main HTTP request.
    """
    status = get_channel_status()
    eligible_phones = sum(1 for u in recipients if _normalize_phone(u.get("phone") or ""))
    eligible_emails = sum(1 for u in recipients if (u.get("email") or "").strip())

    any_configured = any(status.values())
    if any_configured and recipients:
        if async_send:
            threading.Thread(
                target=_dispatch_worker,
                args=(list(recipients), subject, body),
                daemon=True,
            ).start()
        else:
            _dispatch_worker(recipients, subject, body)

    return {
        "channels": status,
        "eligible_phones": eligible_phones,
        "eligible_emails": eligible_emails,
        "external_dispatch_triggered": any_configured and bool(recipients),
    }
