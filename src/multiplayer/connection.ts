export function connectRoom() {
  const url = new URL("/domination", location.href);
  url.protocol = location.protocol === "https:" ? "wss:" : "ws:";
  return new WebSocket(url);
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
