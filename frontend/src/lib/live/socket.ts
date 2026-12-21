/**
 * Django Channels connection with automatic reconnect.
 * The browser sends the HttpOnly rp_access cookie on the handshake (same host, port 8000),
 * so the token never touches JavaScript.
 */
export type SocketEvent = { event: string; order?: Record<string, unknown>; request?: Record<string, unknown>; alerts?: unknown[] };
export type SocketStatus = "connecting" | "live" | "offline";

function wsBase() {
  const configured = process.env.NEXT_PUBLIC_WS_BASE_URL;
  const page = window.location;
  const proto = page.protocol === "https:" ? "wss:" : "ws:";
  if (!configured) return `${proto}//${page.hostname}:8000`;
  try {
    const u = new URL(configured);
    // Cookies are per host name: keep the page's host when both point at this machine.
    const loopback = ["localhost", "127.0.0.1", "[::1]"];
    if (loopback.includes(u.hostname) && loopback.includes(page.hostname)) u.hostname = page.hostname;
    return `${u.protocol}//${u.host}`;
  } catch {
    return configured.replace(/\/$/, "");
  }
}

async function refreshSession(): Promise<boolean> {
  try {
    const res = await fetch("/api/backend/auth/refresh", { method: "POST", credentials: "same-origin" });
    if (res.ok) return true;
    // A guest phone (QR) goes back through the table's sticker; staff go to the login page.
    const qr = document.cookie.split("; ").find((c) => c.startsWith("rp_qr="))?.slice("rp_qr=".length);
    window.location.assign(qr ? `/q/${qr}?again=1` : "/login?reason=session_expired");
    return false;
  } catch {
    return false;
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
  let retryTimer: number | undefined;
  let pingTimer: number | undefined;

  const connect = () => {
    if (closed) return;
    // Retries keep showing "offline" so the banner doesn't flicker on every attempt.
    if (attempt === 0) onStatus("connecting");
    ws = new WebSocket(`${wsBase()}${path}`);
    ws.onopen = () => {
      attempt = 0;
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
      if (e.code === 4401) {
        // Login expired or was revoked: refresh the cookie once, then reconnect. A dead session
        // makes the refresh fail and the API client sends the user to /login.
        if (attempt > 3) return;
        void refreshSession().then((ok) => {
          if (ok && !closed) retryTimer = window.setTimeout(connect, 200);
        });
        return;
      }
      retryTimer = window.setTimeout(connect, Math.min(15_000, 800 * 2 ** attempt));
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
