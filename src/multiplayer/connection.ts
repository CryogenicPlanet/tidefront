export async function connectRoom(code?: string) {
  const url = new URL("/domination", location.href);
  url.protocol = location.protocol === "https:" ? "wss:" : "ws:";
  // Route the upgrade before the first frame. The hint cannot claim a
  // seat: the invite and seat secret are still verified inside the room.
  let protocol = "tidefront.v1";
  if (code && !crypto.subtle) return new WebSocket(url);
  if (code) {
    const digest = await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(code),
    );
    protocol +=
      "." +
      Array.from(new Uint8Array(digest), (x) =>
        x.toString(16).padStart(2, "0"),
      ).join("");
  }
  return new WebSocket(url, protocol);
}
export const seatKey = (code: string) => "tidefront.seat." + code;
export const newToken = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(32)), (x) =>
    x.toString(16).padStart(2, "0"),
  ).join("");
export function savedSeat(code = location.hash.slice(1)) {
  if (!/^[a-f0-9]{32}$/.test(code)) return;
  try {
    const token = localStorage.getItem(seatKey(code));
    if (token) return { type: "resume", code, token } as const;
  } catch {
    return;
  }
}
