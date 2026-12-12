"""Sales forecast: Holt-Winters (additive trend + weekly season) on closed days of net sales.

Pure Python on purpose: one restaurant has at most a few hundred daily points, so a small grid search
over the smoothing constants is instant and needs no numpy/statsmodels on the server.
"""
import math
from datetime import timedelta
from itertools import product

from apps.core.utils import pkt_day_start, pkt_today

from .revenue import revenue_trend

SEASON = 7
ALPHAS = (0.05, 0.1, 0.2, 0.3, 0.45, 0.6)
BETAS = (0.0, 0.02, 0.05, 0.1)
GAMMAS = (0.05, 0.1, 0.2, 0.35, 0.5)
Z80 = 1.2816  # 80% band


def _fit(y, alpha, beta, gamma):
    """Return (level, trend, season list, one-step errors)."""
    m = SEASON
    level = sum(y[:m]) / m
    trend = (sum(y[m:2 * m]) - sum(y[:m])) / (m * m) if len(y) >= 2 * m else 0.0
    season = [y[i] - level for i in range(m)]
    errors = []
    for t in range(m, len(y)):
        s = season[t % m]
        pred = level + trend + s
        errors.append(y[t] - pred)
        new_level = alpha * (y[t] - s) + (1 - alpha) * (level + trend)
        trend = beta * (new_level - level) + (1 - beta) * trend
        season[t % m] = gamma * (y[t] - new_level) + (1 - gamma) * s
        level = new_level
    return level, trend, season, errors


def _best(y):
    best = None
    for a, b, g in product(ALPHAS, BETAS, GAMMAS):
        level, trend, season, errors = _fit(y, a, b, g)
        sse = sum(e * e for e in errors)
        if best is None or sse < best[0]:
            best = (sse, (a, b, g), level, trend, season, errors)
    return best


def _predict(y, horizon):
    """Point forecasts and the residual standard deviation."""
    if len(y) < 2 * SEASON:  # too little history: average of the same weekday
        by_day = [[v for i, v in enumerate(y) if i % SEASON == k] or [sum(y) / max(len(y), 1)] for k in range(SEASON)]
        means = [sum(v) / len(v) for v in by_day]
        preds = [means[(len(y) + h) % SEASON] for h in range(horizon)]
        sd = (sum((v - means[i % SEASON]) ** 2 for i, v in enumerate(y)) / max(len(y) - 1, 1)) ** 0.5
        return preds, sd, None
    _, params, level, trend, season, errors = _best(y)
    n = len(y)
    # Long horizons damp the trend (phi^h), so six months ahead doesn't run away on a short-term slope.
    phi = 1.0 if horizon <= 14 else 0.97
    damped = [sum(phi ** i for i in range(1, h + 2)) for h in range(horizon)]
    preds = [level + damped[h] * trend + season[(n + h) % SEASON] for h in range(horizon)]
    tail = errors[-28:] or errors
    sd = (sum(e * e for e in tail) / max(len(tail) - 1, 1)) ** 0.5
    return preds, sd, params


def sales_forecast(tenant, history_days=56, horizon=7):
    """Forecast net sales for today (if not closed yet) and the next days, with an 80% range."""
    history_days = max(14, min(int(history_days), 180))
    horizon = max(1, min(int(horizon), 186))
    today = pkt_today()
    start = pkt_day_start(today - timedelta(days=history_days))
    rows = revenue_trend(tenant, start, pkt_day_start(today))  # closed days only
    # skip leading days before the restaurant had any sales
    while rows and rows[0]["gross_pkr"] == 0:
        rows.pop(0)
    # a suspended or expired restaurant stops selling: forecast from the last day it was open
    note = None
    if rows and rows[-1]["gross_pkr"] == 0:
        closed = 0
        while rows and rows[-1]["gross_pkr"] == 0:
            rows.pop()
            closed += 1
        if rows:
            note = f"No sales since {rows[-1]['date']} ({closed} closed day{'s' if closed > 1 else ''}). This forecast assumes the restaurant reopens."
    y = [float(r["net_pkr"]) for r in rows]
    if len(y) < SEASON:
        return {"method": "not enough history", "trained_on_days": len(y), "history": [], "forecast": [],
                "note": "Needs at least 7 days of sales before it can forecast."}

    preds, sd, params = _predict(y, horizon)

    # backtest: hide the last week, forecast it, compare (weighted error, so one tiny day can't dominate)
    error_pct = None
    if len(y) >= 3 * SEASON:
        test = y[-SEASON:]
        back, _, _ = _predict(y[:-SEASON], SEASON)
        if sum(test) > 0:
            error_pct = round(100 * sum(abs(a - f) for a, f in zip(test, back, strict=True)) / sum(test), 1)

    out = []
    for h, p in enumerate(preds):
        day = today + timedelta(days=h)
        band = Z80 * sd * math.sqrt(1 + 0.12 * h)
        point = max(0.0, p)
        out.append({"date": day.isoformat(), "weekday": day.strftime("%a"), "net_pkr": round(point),
                    "low_pkr": round(max(0.0, p - band)), "high_pkr": round(max(0.0, p + band))})
    alpha_beta_gamma = {"alpha": params[0], "beta": params[1], "gamma": params[2]} if params else None
    return {
        "method": "Holt-Winters, weekly season" if params else "Same-weekday average",
        "note": note,
        "params": alpha_beta_gamma,
        "trained_on_days": len(y),
        "backtest_error_pct": error_pct,
        "history": [{"date": r["date"], "net_pkr": r["net_pkr"]} for r in rows[-28:]],
        "forecast": out,
        "total_pkr": sum(f["net_pkr"] for f in out),
        "total_low_pkr": sum(f["low_pkr"] for f in out),
        "total_high_pkr": sum(f["high_pkr"] for f in out),
    }
