import { api } from "./api";
import { Zip, ZipPassThrough, strToU8 } from "fflate";
export function beijing(t: string) {
  return t
    ? new Date(Date.parse(t) + 28800000)
        .toISOString()
        .slice(0, 19)
        .replace("T", " ")
    : "";
}
export const events = (r: any): { event: string; at: string }[] =>
  r.history
    ? JSON.parse(r.history)
    : r.stamp
      ? [{ event: "升级前最后提交", at: r.stamp }]
      : [];
export const snapshot = (rows: any[]) =>
  JSON.stringify(
    rows
      .filter((r) => r.files)
      .map((r) => [r.id, r.stamp, r.score, r.history ? events(r).length : 0])
      .sort((a, b) => a[0].localeCompare(b[0])),
  );
function csv(table: any[][]) {
  return (
    "\ufeff" +
    table
      .map((row) =>
        row
          .map(
            (v) =>
              '"' +
              String(v ?? "")
                .replace(/^[\s]*[=+@-]/, (m) => "'" + m)
                .replaceAll('"', '""') +
              '"',
          )
          .join(","),
      )
      .join("\r\n")
  );
}
export function list(rows: any[]) {
  return csv([
    [
      "学号",
      "姓名",
      "状态",
      "分数",
      "审核备注",
      "图片数",
      "最后提交（北京时间）",
    ],
    ...rows.map((r) => [
      r.id + "\t",
      r.name,
      !r.files
        ? "未提交"
        : r.returned
          ? "退回修改"
          : r.score == null
            ? "待审核"
            : "已评分",
      r.score,
      r.note,
      r.files ? JSON.parse(r.files).length : 0,
      beijing(r.submitted),
    ]),
  ]);
}
export function historyTable(rows: any[]) {
  return csv([
    ["学号", "姓名", "北京时间", "操作"],
    ...rows.flatMap((r) =>
      events(r).map((e) => [r.id + "\t", r.name, beijing(e.at), e.event]),
    ),
  ]);
}
export function save(blob: Blob, name: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
export async function backup(rows: any[], progress: (s: string) => void) {
  const name =
    "附加分备份-" +
    beijing(new Date().toISOString()).replace(/[-: ]/g, "") +
    ".zip";
  const handle =
    typeof (window as any).showSaveFilePicker === "function"
      ? await (window as any).showSaveFilePicker({ suggestedName: name })
      : null;
  const out = await handle?.createWritable();
  const parts: Blob[] = [];
  let chunks: Uint8Array[] = [],
    finished = false;
  const zip = new Zip((err, b, last) => {
    if (err) throw err;
    chunks.push(b);
    finished = last;
  });
  async function flush() {
    if (!chunks.length) return;
    const blob = new Blob(chunks as BlobPart[]);
    chunks = [];
    if (out) await out.write(blob);
    else parts.push(blob);
  }
  async function add(path: string, bytes: Uint8Array) {
    const item = new ZipPassThrough(path);
    zip.add(item);
    item.push(bytes, true);
    await flush();
  }
  try {
    await add("全班成绩.csv", strToU8(list(rows)));
    await add("操作记录.csv", strToU8(historyTable(rows)));
    await add(
      "材料关联.csv",
      strToU8(
        csv([
          [
            "学号",
            "图片编号",
            "类型",
            "关联姓名页编号",
            "团队名称",
            "本人身份",
          ],
          ...rows.flatMap((r) => {
            const keys = JSON.parse(r.files || "[]");
            return keys.map((key, i) => {
              const m = r.materials?.[key];
              return [
                r.id + "\t",
                i + 1,
                m?.kind === "extra"
                  ? "补充截图"
                  : m?.kind === "team"
                    ? "团队证明"
                    : "个人证明",
                m?.parent ? keys.indexOf(m.parent) + 1 : "",
                m?.team || "",
                m?.role || "",
              ];
            });
          }),
        ]),
      ),
    );
    const files = rows
      .filter((r) => r.files)
      .flatMap((r) =>
        JSON.parse(r.files).map((key: string, i: number) => ({
          key,
          path:
            r.id +
            "_" +
            r.name.replace(/[^\p{L}\p{N}·]/gu, "_") +
            "/" +
            String(i + 1).padStart(2, "0") +
            ".jpg",
        })),
      );
    for (let i = 0; i < files.length; i++) {
      progress("正在打包图片 " + (i + 1) + " / " + files.length);
      const { key, path } = files[i];
      const res = await api("image", { key });
      if (!res.ok || res.headers.get("content-type") !== "image/jpeg")
        throw Error("材料发生变化或读取失败，请刷新重试");
      await add(path, new Uint8Array(await res.arrayBuffer()));
    }
    const fresh: any = await api("list");
    if (!fresh.rows || snapshot(rows) !== snapshot(fresh.rows))
      throw Error("打包期间记录有变化，请刷新并重新备份");
    zip.end();
    await flush();
    if (!finished) throw Error("压缩未完成，请重试");
    if (out) await out.close();
    else save(new Blob(parts, { type: "application/zip" }), name);
    return "已生成备份，共 " + files.length + " 张图片。请解压核对。";
  } catch (e) {
    if (out) await out.abort().catch(() => {});
    throw e;
  }
}
