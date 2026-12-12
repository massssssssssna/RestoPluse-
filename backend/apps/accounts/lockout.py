"""Per-account login lockout on top of the per-IP throttle.

The IP throttle stops one machine from guessing fast. This stops many machines guessing one
account: after MAX_FAILURES wrong passwords in WINDOW seconds the account refuses logins until the
window passes, even with the right password. Uses Django's cache (use Redis when running several
processes so every process sees the same counter).
"""
import hashlib

from django.core.cache import cache

MAX_FAILURES = 10
WINDOW = 15 * 60


def _key(email: str) -> str:
    return "login-fail:" + hashlib.sha256(email.lower().encode()).hexdigest()


def is_locked(email: str) -> bool:
    return cache.get(_key(email), 0) >= MAX_FAILURES


def record_failure(email: str) -> int:
    key = _key(email)
    if cache.add(key, 1, WINDOW):
        return 1
    try:
        return cache.incr(key)
    except ValueError:  # expired between add and incr
        cache.set(key, 1, WINDOW)
        return 1


def clear(email: str) -> None:
    cache.delete(_key(email))
