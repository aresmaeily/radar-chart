"""Map AI Brain refusals onto the shared /v1 refusal envelope.

Every non-2xx answer from a ``/v1/ai/*`` route has the same body as every other
``/v1`` route: ``{"api_version":"1","error":{"code":<RefusalCode>,"message":..,
"detail":{"ai_code":<brain code>, ...}}}``. The closed :class:`RefusalCode`
enum (owned by the v1 API) is what clients branch on; the brain's own, finer
code (``KILL_SWITCH_ENGAGED``, ``HUMAN_APPROVAL_REQUIRED``…) travels in
``detail.ai_code`` so nothing is lost.

Mapping rules (status follows the shared ``STATUS`` table, never chosen here):

* capability unavailable — a closed gate, an unprovisioned runtime, the kill
  switch → ``ENGINE_UNAVAILABLE`` (503). The service is up; the capability is
  deliberately off.
* governance / lifecycle refusals — human-only actions, forbidden actions,
  illegal or skipped transitions, missing evidence → ``LIFECYCLE_REFUSED`` (409).
* budget or bound violations → ``PARAM_OUT_OF_BOUNDS`` (422).
* unknown ids → ``NOT_FOUND`` (404).
* analysis that cannot run on the given data → ``INPUT_UNAVAILABLE`` (422).
* anything else → ``INVALID_INPUT`` (422).
"""

from __future__ import annotations

from typing import Any

from services.chart_api.v1.errors import Refusal, RefusalCode

_UNAVAILABLE_SUFFIXES = ("_DISABLED", "_NOT_PROVISIONED", "_G2_NOT_PASSED")
_UNAVAILABLE = {"KILL_SWITCH_ENGAGED", "TOOL_UNAVAILABLE", "LLM_PROVIDER_NOT_PROVISIONED"}
_LIFECYCLE = {
    "HUMAN_APPROVAL_REQUIRED", "HUMAN_ONLY", "ILLEGAL_TRANSITION", "STAGE_SKIP_FORBIDDEN",
    "BACKTEST_EVIDENCE_REQUIRED", "EVALUATION_EVIDENCE_REQUIRED", "CANDIDATE_BLOCKED", "ALREADY_DECIDED",
    "RATIONALE_REQUIRED", "GATE_CHANGE_IS_OWNER_ONLY", "UNKNOWN_ACTION_DENIED", "RUN_IDENTITY_IMMUTABLE",
    "TOOL_NOT_ALLOWED", "UNGROUNDED_LLM_OUTPUT", "UNREGISTERED_SOURCE",
}
_BOUNDS = {"BUDGET_ABOVE_CEILING", "TOO_MANY_SPECIALISTS", "RESEARCH_BUDGET_ABOVE_CEILING"}
_NOT_FOUND = {"UNKNOWN_CANDIDATE", "UNKNOWN_PREDICTION", "UNKNOWN_LESSON", "UNKNOWN_RUN", "UNKNOWN_CLAIM",
              "UNKNOWN_EPISODE"}
_INPUT = {"NO_BARS_BEFORE_CUTOFF", "INSUFFICIENT_BARS"}


def v1_code(ai_code: str) -> RefusalCode:
    if ai_code in _UNAVAILABLE or ai_code.endswith(_UNAVAILABLE_SUFFIXES):
        return RefusalCode.ENGINE_UNAVAILABLE
    if ai_code in _LIFECYCLE or ai_code.endswith("_FORBIDDEN"):
        return RefusalCode.LIFECYCLE_REFUSED
    if ai_code in _BOUNDS:
        return RefusalCode.PARAM_OUT_OF_BOUNDS
    if ai_code in _NOT_FOUND:
        return RefusalCode.NOT_FOUND
    if ai_code in _INPUT:
        return RefusalCode.INPUT_UNAVAILABLE
    return RefusalCode.INVALID_INPUT


def ai_refusal(ai_code: str, message: str, **extra: Any) -> Refusal:
    """Build (do not raise) the v1 refusal for a brain refusal code."""
    return Refusal(v1_code(ai_code), message or ai_code, {"ai_code": ai_code, **extra})
