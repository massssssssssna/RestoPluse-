"""Order business rules, split by step of the order journey:

ordering.py  -> waiter / table kiosk / cashier walk-in creates an order
kitchen.py   -> KDS bump PENDING -> PREPARING (stock deduction) -> READY, recall
billing.py   -> cashier shift open/close + idempotent payment + loyalty + QR token
refunds.py   -> audited refunds (never delete a paid order)
"""
