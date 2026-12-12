"""Account statement PDF: what the restaurant sold, refunded and spent in a date range.

Built from the append-only ledgers (payments, refunds, expenses), so the same range always gives
the same statement. reportlab draws it; no browser or headless Chrome is needed on the server.
"""
from collections import defaultdict
from datetime import timedelta
from decimal import Decimal
from io import BytesIO

from django.db.models import Count, Sum
from django.db.models.functions import TruncDate
from django.utils import timezone
from reportlab.graphics.shapes import Drawing, Rect, String
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import mm
from reportlab.platypus import (
    KeepTogether,
    Paragraph,
    SimpleDocTemplate,
    Spacer,
    Table,
    TableStyle,
)

from apps.core.utils import PKT, ZERO
from apps.expenses.models import ExpenseLedger
from apps.orders.models import Order, PaymentRecord, RefundLedger

INK = colors.HexColor("#161618")
MUTED = colors.HexColor("#76746E")
HAIR = colors.HexColor("#E2DED6")
SUBTLE = colors.HexColor("#F3F1EC")
COPPER = colors.HexColor("#9A4A2C")
RED = colors.HexColor("#9E3B31")

BODY = ParagraphStyle("body", fontName="Helvetica", fontSize=8.5, leading=11, textColor=INK)
SMALL = ParagraphStyle("small", parent=BODY, fontSize=7.5, leading=9.5, textColor=MUTED)
H2 = ParagraphStyle("h2", parent=BODY, fontName="Helvetica-Bold", fontSize=10.5, leading=14, spaceBefore=10, spaceAfter=4)


def pkr(v) -> str:
    v = Decimal(v or 0)
    sign = "-" if v < 0 else ""
    return f"{sign}PKR {abs(v):,.0f}"


def _logo(name, city, period):
    d = Drawing(180 * mm, 18 * mm)
    s = 1.6  # 32-unit mark scaled to ~14mm
    y0 = 2 * mm
    for x, y, op in ((1, 24, 0.35), (8, 17, 0.6), (15, 10, 1.0)):
        r = Rect(x * s, y0 + (32 - y - 7) * s, 7 * s, 7 * s, rx=1.6 * s, ry=1.6 * s, strokeColor=None, fillColor=INK)
        r.fillOpacity = op
        d.add(r)
    d.add(Rect(22 * s, y0 + (32 - 1 - 9) * s, 9 * s, 9 * s, rx=1.6 * s, ry=1.6 * s, strokeColor=None, fillColor=COPPER))
    d.add(String(26.5 * s, y0 + 25.3 * s, "+", fontName="Helvetica-Bold", fontSize=11, fillColor=colors.white, textAnchor="middle"))
    d.add(String(58, y0 + 28, "RestoPulse+", fontName="Helvetica-Bold", fontSize=15, fillColor=INK))
    d.add(String(58, y0 + 14, "Account statement", fontName="Helvetica", fontSize=9, fillColor=MUTED))
    d.add(String(180 * mm, y0 + 28, name, fontName="Helvetica-Bold", fontSize=12, fillColor=INK, textAnchor="end"))
    d.add(String(180 * mm, y0 + 14, f"{city}  ·  {period}", fontName="Helvetica", fontSize=9, fillColor=MUTED, textAnchor="end"))
    return d


def _table(rows, widths, align_right=(), zebra=True, total=False):
    t = Table(rows, colWidths=widths, repeatRows=1)
    style = [
        ("FONT", (0, 0), (-1, 0), "Helvetica-Bold", 7.5),
        ("TEXTCOLOR", (0, 0), (-1, 0), MUTED),
        ("FONT", (0, 1), (-1, -1), "Helvetica", 8),
        ("LINEBELOW", (0, 0), (-1, 0), 0.6, HAIR),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("TOPPADDING", (0, 0), (-1, -1), 3),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 3),
    ]
    for c in align_right:
        style.append(("ALIGN", (c, 0), (c, -1), "RIGHT"))
    if zebra:
        for r in range(2, len(rows), 2):
            style.append(("BACKGROUND", (0, r), (-1, r), SUBTLE))
    if total:
        style += [("FONT", (0, -1), (-1, -1), "Helvetica-Bold", 8), ("LINEABOVE", (0, -1), (-1, -1), 0.8, INK),
                  ("BACKGROUND", (0, -1), (-1, -1), colors.white)]
    t.setStyle(TableStyle(style))
    return t


def statement_data(tenant, start, end):
    pays = PaymentRecord.objects.filter(tenant=tenant, created_at__gte=start, created_at__lt=end)
    refunds = RefundLedger.objects.filter(tenant=tenant, created_at__gte=start, created_at__lt=end)
    first_day, last_day = start.astimezone(PKT).date(), (end - timedelta(seconds=1)).astimezone(PKT).date()
    expenses = ExpenseLedger.objects.filter(tenant=tenant, expense_date__gte=first_day, expense_date__lte=last_day)

    days = defaultdict(lambda: {"orders": 0, "gross": ZERO, "refunds": ZERO, "expenses": ZERO})
    for p in pays.annotate(day=TruncDate("created_at", tzinfo=PKT)).values("day").annotate(g=Sum("amount"), n=Count("order_id", distinct=True)):
        days[p["day"]].update(gross=p["g"], orders=p["n"])
    for r in refunds.annotate(day=TruncDate("created_at", tzinfo=PKT)).values("day").annotate(t=Sum("amount")):
        days[r["day"]]["refunds"] = r["t"]
    for e in expenses.values("expense_date").annotate(t=Sum("amount")):
        days[e["expense_date"]]["expenses"] = e["t"]

    gross = pays.aggregate(t=Sum("amount"))["t"] or ZERO
    refund_total = refunds.aggregate(t=Sum("amount"))["t"] or ZERO
    expense_total = expenses.aggregate(t=Sum("amount"))["t"] or ZERO
    return {
        "first_day": first_day, "last_day": last_day, "days": dict(days),
        "gross": gross, "refunds": refund_total, "net": gross - refund_total,
        "expenses": expense_total, "result": gross - refund_total - expense_total,
        "orders": pays.values("order_id").distinct().count(),
        "discounts": pays.aggregate(t=Sum("discount"))["t"] or ZERO,
        "cancelled": Order.objects.filter(tenant=tenant, status="CANCELLED", created_at__gte=start, created_at__lt=end).count(),
        "by_method": {m: t for m, t in pays.values_list("method").annotate(t=Sum("amount"))},
        "by_category": {c: t for c, t in expenses.values_list("category").annotate(t=Sum("amount")).order_by("-t")},
        "refund_rows": list(refunds.order_by("created_at")[:400]),
        "refund_count": refunds.count(),
    }


def build_statement_pdf(tenant, start, end, generated_by):
    d = statement_data(tenant, start, end)
    period = f"{d['first_day']:%d %b %Y} to {d['last_day']:%d %b %Y}"
    buf = BytesIO()
    now = timezone.now().astimezone(PKT)

    def footer(canvas, doc):
        canvas.saveState()
        canvas.setFont("Helvetica", 7)
        canvas.setFillColor(MUTED)
        canvas.drawString(15 * mm, 10 * mm, f"Generated {now:%d %b %Y, %I:%M %p} PKT by {generated_by}. Built from append-only ledgers; paid orders are never deleted.")
        canvas.drawRightString(195 * mm, 10 * mm, f"Page {doc.page}")
        canvas.restoreState()

    doc = SimpleDocTemplate(buf, pagesize=A4, leftMargin=15 * mm, rightMargin=15 * mm, topMargin=14 * mm, bottomMargin=18 * mm,
                            title=f"{tenant.name} statement {period}", author="RestoPulse+")
    story = [_logo(tenant.name, tenant.city, period), Spacer(1, 4 * mm)]

    summary = [
        ["Gross sales", pkr(d["gross"]), "Paid orders", f"{d['orders']:,}"],
        ["Refunds", pkr(-d["refunds"]), "Refund entries", f"{d['refund_count']:,}"],
        ["Net revenue", pkr(d["net"]), "Cancelled orders", f"{d['cancelled']:,}"],
        ["Operating expenses", pkr(-d["expenses"]), "Discounts given", pkr(d["discounts"])],
        ["Operating result", pkr(d["result"]), "Cash / Card", f"{pkr(d['by_method'].get('CASH', 0))} / {pkr(d['by_method'].get('CARD', 0))}"],
    ]
    st = Table(summary, colWidths=[38 * mm, 42 * mm, 38 * mm, 62 * mm])
    st.setStyle(TableStyle([
        ("FONT", (0, 0), (-1, -1), "Helvetica", 9),
        ("TEXTCOLOR", (0, 0), (0, -1), MUTED), ("TEXTCOLOR", (2, 0), (2, -1), MUTED),
        ("ALIGN", (1, 0), (1, -1), "RIGHT"), ("ALIGN", (3, 0), (3, -1), "RIGHT"),
        ("FONT", (0, -1), (1, -1), "Helvetica-Bold", 10), ("TEXTCOLOR", (0, -1), (0, -1), INK),
        ("TEXTCOLOR", (1, -1), (1, -1), RED if d["result"] < 0 else INK),
        ("LINEABOVE", (0, -1), (1, -1), 0.8, INK),
        ("BOX", (0, 0), (-1, -1), 0.6, HAIR), ("BACKGROUND", (0, 0), (-1, -1), colors.white),
        ("TOPPADDING", (0, 0), (-1, -1), 5), ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
        ("LEFTPADDING", (0, 0), (-1, -1), 8), ("RIGHTPADDING", (0, 0), (-1, -1), 8),
    ]))
    story += [Paragraph("Summary", H2), st]

    rows = [["Date", "Orders", "Gross sales", "Refunds", "Net", "Expenses", "Day result"]]
    day = d["first_day"]
    while day <= d["last_day"]:
        r = d["days"].get(day, {"orders": 0, "gross": ZERO, "refunds": ZERO, "expenses": ZERO})
        net = r["gross"] - r["refunds"]
        rows.append([f"{day:%a %d %b %Y}", f"{r['orders']:,}", pkr(r["gross"]), pkr(-r["refunds"]) if r["refunds"] else "-",
                     pkr(net), pkr(-r["expenses"]) if r["expenses"] else "-", pkr(net - r["expenses"])])
        day += timedelta(days=1)
    rows.append(["Total", f"{d['orders']:,}", pkr(d["gross"]), pkr(-d["refunds"]), pkr(d["net"]), pkr(-d["expenses"]), pkr(d["result"])])
    story += [Paragraph("Daily ledger", H2),
              _table(rows, [32 * mm, 16 * mm, 27 * mm, 24 * mm, 27 * mm, 26 * mm, 28 * mm], align_right=range(1, 7), total=True)]

    if d["by_category"]:
        cat = [["Expense category", "Amount"]] + [[c.title(), pkr(t)] for c, t in d["by_category"].items()]
        story += [KeepTogether([Paragraph("Expenses by category", H2), _table(cat, [60 * mm, 40 * mm], align_right=(1,))])]

    if d["refund_rows"]:
        ref = [["Date (PKT)", "Order", "Reason", "Cashier", "Amount"]]
        for r in d["refund_rows"]:
            ref.append([f"{r.created_at.astimezone(PKT):%d %b %Y %H:%M}", f"#{r.order_number_snapshot}",
                        Paragraph(f"{r.reason_category.replace('_', ' ').title()}: {r.reason_note[:140]}", SMALL),
                        r.cashier_name_snapshot, pkr(-r.amount)])
        title = "Refund register" + (f" (first 400 of {d['refund_count']})" if d["refund_count"] > 400 else "")
        story += [Paragraph(title, H2), _table(ref, [30 * mm, 22 * mm, 78 * mm, 28 * mm, 22 * mm], align_right=(4,))]

    doc.build(story, onFirstPage=footer, onLaterPages=footer)
    return buf.getvalue(), d
