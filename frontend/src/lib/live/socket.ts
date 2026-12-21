/**
 * Django Channels connection with automatic reconnect.
 * The browser sends the HttpOnly rp_access cookie on the handshake (same host, port 8000),
 * so the token never touches JavaScript.
 */
import { api, refreshSession } from "@/lib/api/client";
import { QR_COOKIE, onGuestPage, readCookie } from "@/lib/session";

export type SocketEvent = { event: string; order?: Record<string, unknown>; request?: Record<string, unknown>; alerts?: unknown[] };
export type SocketStatus = "connecting" | "live" | "offline";

function wsBase() {
  const configured = process.env.NEXT_PUBLIC_WS_BASE_URL;
  const page = window.location;
  const proto = page.protocol === "https:" ? "wss:" : "ws:";
  if (!configured) return `${proto}//${page.hostname}:8000`;
  try {
    const u = new URL(configured);
    // Cookies are per host name: keep the page's host (localhost, 127.0.0.1, or LAN IP for tablets/KDS).
    const loopback = ["localhost", "127.0.0.1", "[::1]"];
    if (loopback.includes(u.hostname)) u.hostname = page.hostname;
    return `${u.protocol}//${u.host}`;
  } catch {
    return configured.replace(/\/$/, "");
  }
}

export function openSocket(
  path: string,
  onEvent: (e: SocketEvent) => void,
  onStatus: (s: SocketStatus) => void
): () => void {
  let ws: WebSocket | null = null;
  let closed = false;
  let attempt = 0;
  let expired = 0; // 4401 closes in a row, counted apart from ordinary drops
  let retryTimer: number | undefined;
  let pingTimer: number | undefined;

  const connect = () => {
    if (closed) return;
    // Retries keep showing "offline" so the banner doesn't flicker on every attempt.
    if (attempt === 0) onStatus("connecting");
    // A guest's table screen signs the socket in with the guest cookie (rp_guest), not the staff one.
    const guest = onGuestPage();
    ws = new WebSocket(`${wsBase()}${path}${guest ? `${path.includes("?") ? "&" : "?"}as=guest` : ""}`);
    ws.onopen = () => {
      attempt = 0;
      expired = 0;
      onStatus("live");
      pingTimer = window.setInterval(() => ws?.readyState === WebSocket.OPEN && ws.send(JSON.stringify({ type: "ping" })), 25_000);
    };
    ws.onmessage = (m) => {
      try {
        onEvent(JSON.parse(String(m.data)) as SocketEvent);
      } catch {
        // ignore malformed frames
      }
    };
    ws.onclose = (e) => {
      window.clearInterval(pingTimer);
      onStatus("offline");
      if (closed || e.code === 4403) return; // 4403 = wrong role/tenant: retrying won't help
      attempt += 1;
      if (e.code === 4401 && onGuestPage()) {
        // A guest phone has no refresh token: its table session ended, so go back through the sticker.
        // eslint-disable-next-line @next/next/no-location-assign-relative-destination
        window.location.assign(`/q/${encodeURIComponent(readCookie(QR_COOKIE) ?? "")}?again=1`);
        return;
      }
      if (e.code === 4401) {
        // Login expired or was revoked: refresh the cookie, then reconnect. Only a clear "this login is
        // over" sends the user to /login; if the server is just down we keep trying.
        expired += 1;
        void refreshSession().then((result) => {
          if (closed) return;
          if (result === "ended") {
            // eslint-disable-next-line @next/next/no-location-assign-relative-destination
            window.location.assign("/login?reason=session_expired");
            return;
          }
          const wait = result === "ok" && expired <= 3 ? 200 : Math.min(15_000, 800 * 2 ** attempt);
          retryTimer = window.setTimeout(connect, wait);
        });
        return;
      }
      // An expired login is refused before the socket opens, which looks the same as a dropped line
      // (1006). Asking who we are first renews the cookie if needed, so the next try gets in.
      retryTimer = window.setTimeout(
        () => void api.get("auth/me").catch(() => undefined).then(connect),
        Math.min(15_000, 800 * 2 ** attempt)
      );
    };
  };

  connect();
  return () => {
    closed = true;
    window.clearTimeout(retryTimer);
    window.clearInterval(pingTimer);
    ws?.close();
  };
}
