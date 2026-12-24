let token = "";
export function currentSession() {
  return token;
}
export function restoreSession(value: string) {
  token = value;
}
export async function api(action: string, data: any = {}, file?: Blob) {
  // Bound startup reads, including response decoding. Never replay a write.
  if (action !== "mine" && action !== "info" && action !== "list")
    return request(action, data, file);
  const controller =
    typeof AbortController === "function" ? new AbortController() : undefined;
  let timer;
  try {
    return await Promise.race([
      request(action, data, file, controller?.signal),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          reject(Error("连接超时，请切换网络重试"));
          controller?.abort();
        }, 12000);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}
async function request(
  action: string,
  data: any,
  file?: Blob,
  signal?: AbortSignal,
) {
  const r = await fetch(
    "https://qzewsffiztsdpgqajwyy.supabase.co/functions/v1/class-score/" +
      action,
    {
      method: "POST",
      signal,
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
