"""Cost models for the deterministic backtest engine.

Fill arithmetic follows the upstream execution model
(shekar-saham backend/app/engines/execution_model.py, ``apply_spread_slippage``):
buy  -> price * (1 + spread/2) * (1 + slippage);
sell -> price * (1 - spread/2) * (1 - slippage).
Commission is a percent of fill notional, but unlike upstream (one symmetric
``commission_pct``) it is side-specific so the Tehran Stock Exchange's
asymmetric buy/sell schedule can be expressed.

TSE / IFB fee preset — PROVISIONAL:
  TSE equities: buy 0.3712 %, sell 0.88 % (sell includes the 0.5 % transfer tax).
  IFB equities: buy 0.3632 %, sell 0.88 %.
  Sources (retrieved 2026-12-15, not verified against the SEO bulletin PDF itself):
  - https://help.irfarabi.com/کارمزد-معاملات/اطلاعات-عمومی/ (table: بورس 0.003712 / 0.0088, فرابورس 0.003632 / 0.0088; updated 1405/04/16)
  - https://maskanbrokerage.ir/fee-rate (same table)
  - https://idbr.ir/fees (cites "سقف نرخ کارمزدها و خدمات در بازار سرمایه ایران", ed. 49, SEO, 1405/04/27)
  Not modelled: per-trade fee caps (e.g. broker cap 300M rial per trade), minimum fees,
  ETF/bond rates. Rates are statutory *caps*; a broker may charge less.
"""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

TSE_FEE_SOURCE = {
    "status": "PROVISIONAL",
    "retrieved": "2026-12-15",
    "urls": [
        "https://help.irfarabi.com/%DA%A9%D8%A7%D8%B1%D9%85%D8%B2%D8%AF-%D9%85%D8%B9%D8%A7%D9%85%D9%84%D8%A7%D8%AA/%D8%A7%D8%B7%D9%84%D8%A7%D8%B9%D8%A7%D8%AA-%D8%B9%D9%85%D9%88%D9%85%DB%8C/",
        "https://maskanbrokerage.ir/fee-rate",
        "https://idbr.ir/fees",
    ],
    "note": "Statutory caps per SEO fee schedule ed. 49 (1405/04/27) as quoted by brokers; per-trade caps not modelled.",
}

PRESETS: dict[str, dict[str, float]] = {
    "none": {"buy_commission_pct": 0.0, "sell_commission_pct": 0.0},
    "tse": {"buy_commission_pct": 0.3712, "sell_commission_pct": 0.88},
    "ifb": {"buy_commission_pct": 0.3632, "sell_commission_pct": 0.88},
}


class CostModel(BaseModel):
    """Explicit, echoed execution costs. Percent units (0.1 = 0.1 %)."""

    model_config = ConfigDict(frozen=True, extra="forbid")

    preset: Literal["none", "tse", "ifb", "custom"] = "none"
    buy_commission_pct: float = Field(0.0, ge=0, le=10)
    sell_commission_pct: float = Field(0.0, ge=0, le=10)
    spread_pct: float = Field(0.0, ge=0, le=10, description="full spread as % of mid; half applied per side")
    slippage_pct: float = Field(0.0, ge=0, le=10, description="adverse slippage % applied after spread")

    @classmethod
    def from_request(cls, data: dict | None) -> "CostModel":
        data = dict(data or {})
        preset = data.get("preset", "none")
        if preset in PRESETS:
            for k, v in PRESETS[preset].items():
                data.setdefault(k, v)
        return cls(**data)

    def fill_price(self, raw: float, side: Literal["buy", "sell"]) -> float:
        s = self.spread_pct / 100.0
        sl = self.slippage_pct / 100.0
        if side == "buy":
            return raw * (1.0 + s / 2.0) * (1.0 + sl)
        return raw * (1.0 - s / 2.0) * (1.0 - sl)

    def commission(self, notional: float, side: Literal["buy", "sell"]) -> float:
        pct = self.buy_commission_pct if side == "buy" else self.sell_commission_pct
        return notional * pct / 100.0

    def spread_slippage_cash(self, notional: float) -> tuple[float, float]:
        return notional * (self.spread_pct / 100.0) / 2.0, notional * self.slippage_pct / 100.0

    def describe(self) -> dict:
        d = self.model_dump()
        if self.preset in ("tse", "ifb"):
            d["source"] = TSE_FEE_SOURCE
        return d
