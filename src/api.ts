let token = "";
export function currentSession() {
  return token;
}
export function restoreSession(value: string) {
  token = value;
}
export async function api(action: string, data: any = {}, file?: Blob) {
  const r = await fetch(
    "https://qzewsffiztsdpgqajwyy.supabase.co/functions/v1/class-score/" +
      action,
    {
      method: "POST",
      headers: {
        "content-type": file ? "image/jpeg" : "application/json",
        "x-session": token,
        "x-stamp": data.stamp || "",
      },
      body: file || JSON.stringify(data),
    },
  );
  if (action === "image" && r.ok) return r;
  const v = await r.json();
  if (!r.ok || v.error) throw Error(v.error || "请求失败");
  if (["login", "student"].includes(action)) token = v.token;
  if (action === "logout") token = "";
  return v;
}
