// Keep administrator sessions separate from student and legacy credentials.
const adminPage = location.pathname.includes("/admin/");
const sessionSlot = adminPage
  ? "class-score:admin:v1"
  : "class-score:student:v2";
export function savedSession() {
  try {
    return localStorage.getItem(sessionSlot) || "";
  } catch {
    return "";
  }
}
export function persistSession(token: string) {
  try {
    if (!token) return false;
    localStorage.setItem(sessionSlot, token);
    if (!adminPage) localStorage.removeItem(slot);
    return savedSession() === token;
  } catch {
    return false;
  }
}
const slot = "class-score:student:v1";

async function deviceKey(id: string, name: string, salt: Uint8Array) {
  const material = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(JSON.stringify([id, name])),
    "PBKDF2",
    false,
    ["deriveKey"],
  );
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", hash: "SHA-256", salt, iterations: 600000 },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}
export function remembered() {
  try {
    return !!localStorage.getItem(slot);
  } catch {
    return false;
  }
}
export function forget() {
  try {
    if (!adminPage) localStorage.removeItem(slot);
    localStorage.removeItem(sessionSlot);
    return (adminPage || !localStorage.getItem(slot)) && !savedSession();
  } catch {
    return false;
  }
}
export async function readCode(id: string, name: string) {
  try {
    const value = localStorage.getItem(slot);
    if (!value) return "";
    const raw = Uint8Array.from(JSON.parse(value));
    const key = await deviceKey(id, name, raw.slice(0, 16));
    return new TextDecoder().decode(
      await crypto.subtle.decrypt(
        { name: "AES-GCM", iv: raw.slice(16, 28) },
        key,
        raw.slice(28),
      ),
    );
  } catch {
    return "";
  }
}
