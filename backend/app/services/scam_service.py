"""
Scam session detection service — Digital Arrest Scam Detection & Alerting.
Place at: app/services/scam_service.py

Classifies an active call/session transcript for scam patterns and
assigns an alert priority for downstream telecom/MHA-style alerting.
"""

import os
import json
import logging
from groq import Groq
from app.models.schemas import ScamSessionRequest, ScamSessionResponse
from app.services import graph_service
from app.services.llm_utils import clean_str_list, normalize_confidence, strip_json_fences

logger = logging.getLogger(__name__)
client = Groq(api_key=os.environ.get("GROQ_API_KEY"))

MODEL = "openai/gpt-oss-20b"

SYSTEM_PROMPT = """You are a real-time scam session classifier for a law-enforcement-facing platform in India.
Given a transcript or description of an ongoing call/video-call session, determine if it matches
"digital arrest", impersonation, credential-theft, or related fraud session patterns.

Known scam patterns to detect (flag is_scam_session: true if ANY of these apply):
1. Digital arrest / authority impersonation:
   - Caller claims to be CBI, ED, Customs, Narcotics, Police, RBI, Income Tax, Cyber Crime Cell, or TRAI official
   - Claims about a parcel/package containing illegal items (drugs, fake passports) linked to the victim
   - Claims of a criminal complaint, FIR, Aadhaar/SIM misuse, or financial fraud case against the victim
   - Demands the victim stay on the call/video call continuously ("do not disconnect", "stay on the line")
   - Isolates victim from family/friends, threatens arrest, tells them to keep the matter secret
   - Demands money transfer to a "verification account", "safe government account", or for "clearing name"
   - IMPORTANT — detect EARLY-STAGE digital arrest calls: if a caller impersonates a law enforcement or
     regulatory authority AND references a case, complaint, or investigation against the victim, classify
     as is_scam_session: true even if no money has been demanded yet.

2. Credential / OTP / PIN / password harvesting & remote-access scams:
   - ANY caller (whether claiming to be bank staff, KYC desk, customer care, friend, relative, or stranger)
     asking the victim to share an OTP, debit/credit card PIN, UPI PIN, CVV, phone password, or
     netbanking/banking password, or asking to install a remote-access app (e.g. AnyDesk, TeamViewer).
   - Even if the caller sounds polite, calm, or claims there is "no urgency" (e.g. "courtesy KYC call"),
     asking for an OTP, PIN, or banking password over a call is ALWAYS a scam signal (is_scam_session: true).

3. Emergency / relative-in-trouble / accident impersonation scams:
   - Caller claims a family member or friend met with an accident, is in police custody, or is in urgent
     trouble and uses this pretext to demand money transfer, phone passwords, banking passwords, or card PINs.

4. Other fraud sessions:
   - Fake courier/customs clearance fee demands, investment/task scams promising guaranteed returns with
     upfront fees or secrecy, or threatening disconnection/arrest unless immediate payment is made.

WHAT IS NOT A SCAM SESSION (classify as is_scam_session: false):
A call is routine and legitimate ONLY when there is NO authority-impersonation legal/arrest threat, NO
emergency/accident pretext for money or credentials, and NO request for money transfer, OTP, PIN,
password, card details, or remote access. Examples of legitimate calls:
- A bank, hospital, telemedicine clinic, housing society, ISP, employer, electricity board, or business
  following up on a service (appointment reminders, doctor video follow-ups, complaint resolution checks,
  router replacement scheduling, maintenance notices, interview scheduling, portal announcements).
- A request for a VIDEO CALL alone, or an urgent/formal tone alone (e.g. urgent society water tank
  inspection, doctor follow-up video call), is NEVER sufficient grounds to flag a session when no
  fraudulent pretext or credential/money ask is present.

Respond with ONLY a JSON object, no preamble, no markdown fences:

{
  "is_scam_session": <true|false>,
  "confidence": <float 0-1>,
  "scam_type": "digital_arrest" | "otp_fraud" | "impersonation_scam" | "courier_scam" | "investment_scam" | "other" | null,
  "matched_patterns": [<short strings naming specific scam patterns found, empty list [] if safe>],
  "explanation": "<2-3 clear sentences explaining why this session was classified as a scam or judged safe, citing specific cues from the transcript and claimed identity>",
  "recommended_action": "<concrete next step for the operator/caller, e.g. terminate call and log number / report at 1930 or cybercrime.gov.in, or 'No action needed — routine session' if safe>",
  "alert_priority": "low" | "medium" | "high" | "critical"
}

scam_type rules:
- Use actual JSON null (NOT the string "null") when is_scam_session is false.
- Use "digital_arrest" for CBI/ED/Police/TRAI/Cyber Cell/Customs investigation or arrest coercion.
- Use "otp_fraud" for OTP/PIN/password/KYC credential harvesting (including fake bank/KYC calls).
- Use "impersonation_scam" for callers impersonating relatives, friends, or emergency contacts (e.g. accident/trouble pretexts) to extract money, passwords, or PINs.

alert_priority guidance:
- "critical": active demand for money transfer, banking passwords, PINs, or OTPs combined with impersonation/emergency pretext, threats, or isolation tactics
- "high": strong scam pattern match (authority claim + case/complaint claim + stay-on-line pressure, or direct request for OTP/PIN/banking password)
- "medium": early-stage suspicious elements or ambiguous scam indicators without full escalation
- "low": legitimate/routine call with is_scam_session: false
"""


def _normalize_scam_type(value) -> str | None:
    if value is None or not isinstance(value, str):
        return None
    cleaned = value.strip()
    if not cleaned or cleaned.lower() in {"null", "none", "n/a", "na"}:
        return None
    return cleaned


def classify_session(request: ScamSessionRequest) -> ScamSessionResponse:
    context_lines = [f'Transcript/description:\n"""{request.transcript}"""']
    if request.claimed_identity:
        context_lines.append(f"Caller claimed identity: {request.claimed_identity}")
    if request.caller_number:
        context_lines.append(f"Caller number: {request.caller_number}")
    context_lines.append(f"Video call: {request.video_call}")

    user_prompt = "\n".join(context_lines) + "\n\nClassify this session and respond with the JSON object only."

    try:
        response = client.chat.completions.create(
            model=MODEL,
            messages=[
                {"role": "system", "content": SYSTEM_PROMPT},
                {"role": "user", "content": user_prompt},
            ],
            response_format={"type": "json_object"},
            temperature=0.2,
        )
        raw_text = strip_json_fences(response.choices[0].message.content or "")
        data = json.loads(raw_text)
    except json.JSONDecodeError:
        data = {
            "is_scam_session": True,
            "confidence": 0.5,
            "scam_type": "other",
            "matched_patterns": ["Automated parsing failed — flagged for manual review"],
            "explanation": "The automated classifier returned an unparseable response, so this session was flagged for manual review as a precaution.",
            "recommended_action": "Review the transcript manually and avoid sharing any OTP, PIN, password, or transferring funds.",
            "alert_priority": "medium",
        }
    except Exception as e:
        data = {
            "is_scam_session": True,
            "confidence": 0.3,
            "scam_type": "other",
            "matched_patterns": [f"Classification service temporarily unavailable ({type(e).__name__})"],
            "explanation": "The automated classification service is temporarily unavailable. Treat any request for OTPs, PINs, passwords, or urgent transfers as suspicious until verified.",
            "recommended_action": "Disconnect if pressured for money or credentials, and verify independently or report at cybercrime.gov.in / 1930.",
            "alert_priority": "medium",
            "service_unavailable": True,
        }

    is_scam = bool(data.get("is_scam_session", False))
    scam_type = _normalize_scam_type(data.get("scam_type")) if is_scam else None
    matched_patterns = clean_str_list(data.get("matched_patterns"))

    raw_priority = str(data.get("alert_priority", "low" if not is_scam else "medium")).lower().strip()
    alert_priority = raw_priority if raw_priority in {"low", "medium", "high", "critical"} else ("medium" if is_scam else "low")
    confidence = normalize_confidence(data.get("confidence"), default=0.5)

    explanation = str(data.get("explanation") or "").strip()
    if not explanation:
        if is_scam and matched_patterns:
            explanation = f"Flagged as a potential scam based on: {'; '.join(matched_patterns)}."
        elif is_scam:
            explanation = "Flagged as a potential scam session based on the caller's claims and requests."
        else:
            explanation = "No scam indicators, authority impersonation, or credential/payment requests were detected in this session."

    recommended_action = str(data.get("recommended_action") or "").strip()
    if not recommended_action:
        recommended_action = (
            "Advise disconnecting immediately, do not share OTPs/PINs/passwords or transfer funds, and report at cybercrime.gov.in or call 1930."
            if is_scam
            else "No action needed — session appears routine."
        )

    result = ScamSessionResponse(
        is_scam_session=is_scam,
        confidence=confidence,
        scam_type=scam_type,
        matched_patterns=matched_patterns,
        explanation=explanation,
        recommended_action=recommended_action,
        alert_priority=alert_priority,
    )

    if result.is_scam_session and request.caller_number and request.caller_number.strip():
        try:
            graph_service.auto_ingest_from_detection(
                phone_number=request.caller_number.strip(),
                source="scam_session_detector",
                scam_type=result.scam_type,
                complaint_text=request.transcript,
            )
        except Exception as e:
            logger.warning("Failed to auto-ingest scam session into fraud graph: %s", e)

    return result
