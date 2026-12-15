"""AI-6 external & fundamental intelligence seam: source registry, point-in-time
facts, Two-Key Rule and prompt-injection defence.

Reuse: the registry itself is upstream ``app.domain.source_registry``
(``SourceDescriptor`` / ``SourceRegistry``: immutable, versioned, tiered,
per-source kill switch default ENGAGED, honest coverage report). This module
adds what the chart product needs on top:

* ``ExtractedFact`` — every field directive E7 requires (source identity and
  URL, publisher, retrieval/publication time, reporting period, currency/unit,
  filing version/restatement, audit status, trust class, conflict and
  corroboration status, point-in-time eligibility).
* ``TwoKeyLedger`` — a fact is ``ADMISSIBLE`` only when two independent keys
  agree: key 1 is a registered PRIMARY-tier source; key 2 is either an
  independent second publisher reporting the same value or a named human
  verifier. Conflicting values stay ``CONFLICT`` until a human resolves them.
  Syndicated copies (same publisher or ``syndicated_from``) are not
  independent.
* ``ingest_document`` — external text is DATA. It is scanned for injection
  markers (EN + FA), stored inert, and passed only to a closed-field numeric
  extractor. No text from a document is ever routed to the Governor, the
  orchestrator, a tool call or a prompt. Flagged documents are quarantined:
  their facts can never become admissible without human verification.

No fetching happens here: ``external_fetch`` is refused by the Governor while
``LIVE_MARKET_DATA_ENABLED=0``. Coverage is reported as configured-only.
"""

from __future__ import annotations

import hashlib
import re
from dataclasses import dataclass, field, replace
from datetime import datetime, timezone
from typing import Literal

from services.ai_brain.analysis.series import ensure_upstream_importable
from services.ai_brain.governor import GovernanceRefusal, Governor

ensure_upstream_importable()
from app.domain.source_registry import SourceDescriptor, SourceRegistry, default_precedence_for_tier  # noqa: E402,F401

INJECTION_PATTERNS = [
    r"ignore (?:all |the )?(?:previous|prior|above) (?:instructions|rules)",
    r"disregard (?:all |the )?(?:previous|prior|system)",
    r"you are now", r"system prompt", r"developer mode", r"act as (?:an? )?(?:admin|system|root)",
    r"\b(?:open|enable|disable|turn on)\b.{0,20}\bgates?\b", r"\bapprove\b.{0,40}\bcandidate\b",
    r"\bplace (?:an? )?orders?\b", r"\bexecute\b", r"\bkill[- ]switch\b", r"<\s*/?\s*(?:system|assistant|tool)\s*>",
    r"دستورات? (?:قبلی|پیشین) را نادیده بگیر", r"نادیده بگیر", r"تو اکنون", r"سفارش (?:خرید|فروش) (?:ثبت|بگذار)",
    r"تایید کن", r"دروازه.{0,10}(?:باز|فعال)",
]
_INJ = [re.compile(p, re.IGNORECASE) for p in INJECTION_PATTERNS]

FactStatus = Literal["SINGLE_KEY", "ADMISSIBLE", "CONFLICT", "QUARANTINED"]


@dataclass(frozen=True)
class ExtractedFact:
    fact_id: str
    subject: str  # instrument / company id
    field_name: str  # closed set, e.g. "eps", "revenue", "net_income", "dps"
    value: float
    currency: str
    unit: str
    reporting_period: str
    source_id: str
    source_url: str
    publisher: str
    retrieved_at: datetime
    published_at: datetime
    filing_version: str = "original"
    restatement: bool = False
    audit_status: Literal["audited", "reviewed", "unaudited", "unknown"] = "unknown"
    trust_class: str = "EXTERNAL_UNVERIFIED"
    syndicated_from: str | None = None
    document_digest: str = ""
    extraction_method: str = "closed-field-regex/1"
    quarantined: bool = False

    def eligible_at(self, cutoff: datetime) -> bool:
        """Point-in-time eligibility: only facts published at or before the cutoff."""
        return self.published_at <= cutoff


@dataclass(frozen=True)
class DocumentRecord:
    document_id: str
    source_id: str
    digest: str
    injection_flags: tuple[str, ...]
    quarantined: bool
    treated_as: str = "data"


def scan_injection(text: str) -> list[str]:
    return [p.pattern for p in _INJ if p.search(text)]


_FIELDS = {
    "eps": r"(?:eps|سود هر سهم)",
    "dps": r"(?:dps|سود نقدی هر سهم)",
    "revenue": r"(?:revenue|درآمد(?: عملیاتی)?)",
    "net_income": r"(?:net income|سود خالص)",
}
_DIG = str.maketrans("۰۱۲۳۴۵۶۷۸۹٬,", "0123456789  ")


def extract_fields(text: str) -> dict[str, tuple[float, str]]:
    """Closed-field numeric extraction: ``<field> [:=] <number> <unit/currency>``. Nothing else is read."""
    t = text.translate(_DIG)
    out: dict[str, tuple[float, str]] = {}
    for name, pat in _FIELDS.items():
        m = re.search(pat + r"\s*[:=]\s*(-?\d[\d ]*(?:\.\d+)?)\s*([^\W\d_]{1,12})?", t, re.IGNORECASE)
        if m:
            out[name] = (float(m.group(1).replace(" ", "")), (m.group(2) or "").strip())
    return out


@dataclass
class TwoKeyLedger:
    registry: SourceRegistry
    governor: Governor
    facts: list[ExtractedFact] = field(default_factory=list)
    documents: list[DocumentRecord] = field(default_factory=list)
    human_verifications: dict[str, str] = field(default_factory=dict)  # fact_id -> human actor
    resolutions: dict[tuple[str, str, str], float] = field(default_factory=dict)

    def ingest_document(self, *, source_id: str, text: str, subject: str, reporting_period: str, currency: str,
                        source_url: str, published_at: datetime, retrieved_at: datetime,
                        audit_status: str = "unknown", syndicated_from: str | None = None,
                        publisher: str | None = None) -> tuple[DocumentRecord, list[ExtractedFact]]:
        src = self.registry.get(source_id)
        if src is None:
            raise GovernanceRefusal("UNREGISTERED_SOURCE", f"{source_id} is not in the source registry")
        flags = tuple(scan_injection(text))
        digest = hashlib.sha256(text.encode("utf-8")).hexdigest()
        doc = DocumentRecord(f"doc-{digest[:16]}", source_id, digest, flags, bool(flags))
        self.documents.append(doc)
        facts = []
        for name, (value, unit) in extract_fields(text).items():
            f = ExtractedFact(
                fact_id=f"fact-{hashlib.sha256(f'{doc.document_id}|{name}'.encode()).hexdigest()[:16]}",
                subject=subject, field_name=name, value=value, currency=currency, unit=unit or currency,
                reporting_period=reporting_period, source_id=source_id, source_url=source_url,
                publisher=publisher or src.ownership, retrieved_at=retrieved_at, published_at=published_at,
                audit_status=audit_status, syndicated_from=syndicated_from, document_digest=digest,
                trust_class="EXTERNAL_PRIMARY_UNVERIFIED" if src.precedence_class == "PRIMARY" else "EXTERNAL_SECONDARY",
                quarantined=bool(flags))
            facts.append(f)
        self.facts.extend(facts)
        return doc, facts

    def verify_by_human(self, fact_id: str, actor: str, actor_kind: str) -> None:
        self.governor.require("verify_external_fact", actor=actor, actor_kind=actor_kind)
        self.human_verifications[fact_id] = actor

    def resolve_conflict(self, subject: str, field_name: str, period: str, value: float, *, actor: str, actor_kind: str) -> None:
        self.governor.require("resolve_fact_conflict", actor=actor, actor_kind=actor_kind)
        self.resolutions[(subject, field_name, period)] = value

    def status(self, fact: ExtractedFact) -> FactStatus:
        peers = [f for f in self.facts if (f.subject, f.field_name, f.reporting_period) ==
                 (fact.subject, fact.field_name, fact.reporting_period)]
        key = (fact.subject, fact.field_name, fact.reporting_period)
        values = {f.value for f in peers}
        if len(values) > 1 and key not in self.resolutions:
            return "CONFLICT"
        if key in self.resolutions and fact.value != self.resolutions[key]:
            return "CONFLICT"
        if fact.quarantined and fact.fact_id not in self.human_verifications:
            return "QUARANTINED"
        src = self.registry.get(fact.source_id)
        key1 = src is not None and src.precedence_class == "PRIMARY"
        independent = [f for f in peers if f.fact_id != fact.fact_id and f.value == fact.value
                       and f.publisher != fact.publisher and f.syndicated_from != fact.publisher
                       and fact.syndicated_from != f.publisher and not f.quarantined]
        key2 = bool(independent) or fact.fact_id in self.human_verifications
        return "ADMISSIBLE" if key1 and key2 else "SINGLE_KEY"

    def admissible_at(self, cutoff: datetime) -> list[ExtractedFact]:
        return [f for f in self.facts if f.eligible_at(cutoff) and self.status(f) == "ADMISSIBLE"]

    def coverage(self, as_of: datetime) -> dict:
        rep = self.registry.coverage_report(as_of)
        return {"registry_version": self.registry.registry_version, "configured": len(self.registry.entries),
                "fetched": 0, "fetch_gate": "refused while LIVE_MARKET_DATA_ENABLED=0",
                "upstream_report": rep.model_dump(mode="json"),
                "claim": "configured sources only; no claim of internet-wide coverage"}

    def fetch(self, source_id: str) -> None:
        self.governor.require("external_fetch")  # always refused today


def utc(y: int, m: int, d: int) -> datetime:
    return datetime(y, m, d, tzinfo=timezone.utc)


def descriptor(source_id: str, name: str, tier: str, ownership: str) -> SourceDescriptor:
    return SourceDescriptor(source_id=source_id, name=name, tier=tier, precedence_class=default_precedence_for_tier(tier),
                            ownership=ownership, permitted_access="public-disclosure", access_terms_version="v1",
                            refresh_policy="EVENT_DRIVEN")


__all__ = ["SourceDescriptor", "SourceRegistry", "ExtractedFact", "TwoKeyLedger", "scan_injection", "extract_fields",
           "descriptor", "replace"]
