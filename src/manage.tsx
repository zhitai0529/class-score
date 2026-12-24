import { api } from "./api";
import { useState } from "react";
import {
  backup,
  beijing,
  events,
  historyTable,
  save,
  snapshot,
} from "./backup";
import { CalendarClock, Archive, History, Trash2 } from "lucide-react";
export function Manage({ data, busy, closed, load, notify, lock }: any) {
  const [progress, setProgress] = useState("");
  const [expanded, setExpanded] = useState(false);
  const rows: any[] = data.rows;
  const submitted = rows.filter((r) => r.files);
  const count = submitted.reduce((n, r) => n + JSON.parse(r.files).length, 0);
  const date = beijing(data.deadline).slice(0, 16).replace(" ", "T");
  async function change(action: string, extra: Record<string, string>) {
    lock(true);
    notify("");
    try {
      const result = await api(action, extra);
      await load();
      notify("收集时间已更新");
      if (!result.error) setExpanded(false);
    } catch {
      notify("连接异常，请刷新确认结果");
    } finally {
      lock(false);
    }
  }
  async function pack() {
    lock(true);
    notify("");
    setProgress("正在准备备份…");
    try {
      notify(await backup(rows, setProgress));
    } catch (e: any) {
      notify(
        e.name === "AbortError"
          ? "已取消备份"
          : e.message || "请使用电脑浏览器重试",
      );
    } finally {
      lock(false);
      setProgress("");
    }
  }
  const recent = rows
    .flatMap((r) => events(r).map((e) => ({ ...e, name: r.name, id: r.id })))
    .concat(data.log || [])
    .sort((a, b) => b.at.localeCompare(a.at));
  return (
    <article className="tools">
      <h2>
        全班附加分合计　
        {(
          rows.reduce((n, r) => n + Math.round((r.score || 0) * 100), 0) / 100
        ).toFixed(2)}
      </h2>
      <div className="metrics">
        {[
          ["已交", submitted.length],
          ["未交", rows.length - submitted.length],
          [
            "待审",
            submitted.filter((r) => !r.returned && r.score == null).length,
          ],
          ["图片", count],
        ].map(([k, v]) => (
          <div key={k}>
            <strong>{v}</strong>
            {k}
          </div>
        ))}
      </div>
      <details>
        <summary>
          <CalendarClock size={18} />
          收集时间
          <span>
            {closed
              ? "已截止"
              : date
                ? date.replace("T", " ") + " 截止"
                : "不限时"}
          </span>
        </summary>
        <form
          key={data.deadline || "free"}
          onSubmit={(e) => {
            e.preventDefault();
            const raw = new FormData(e.currentTarget).get("time");
            const t = new Date(raw + ":00+08:00");
            if (
              t.getTime() <= Date.now() &&
              !confirm("所选时间已过，保存后将立即截止。继续吗？")
            )
              return;
            change("deadline", { deadline: t.toISOString() });
          }}
        >
          <label>
            截止时间（北京时间）
            <input
              required
              name="time"
              type="datetime-local"
              min="2020-01-01T00:00"
              max="2099-12-31T23:59"
              defaultValue={date}
            />
          </label>
          <p>截止后停止首次提交和修改，保留凭码查看与班长评分。</p>
          <button className="on" disabled={busy}>
            保存时间
          </button>
          {closed || data.deadline ? (
            <button
              disabled={busy}
              type="button"
              onClick={() =>
                confirm("恢复不限时收集？") &&
                change("deadline", { deadline: "" })
              }
            >
              取消截止
            </button>
          ) : null}
          {!closed && (
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                confirm("立即停止提交与修改？") &&
                change("deadline", { deadline: "now" })
              }
            >
              立即截止
            </button>
          )}
        </form>
      </details>
      <details>
        <summary>
          <Archive size={18} />
          批量备份<span>{count} 张图片</span>
        </summary>
        <p>
          ZIP
          包含全班成绩、操作记录，以及按“学号_姓名”分文件夹保存的证明。图片较多时建议用电脑浏览器下载。请妥善保管。
        </p>
        <button className="on" disabled={busy} onClick={pack}>
          {progress || "下载全班 ZIP"}
        </button>
      </details>
      <details>
        <summary>
          <History size={18} />
          操作记录<span>{recent.length} 条</span>
        </summary>
        <button
          onClick={() =>
            save(
              new Blob([historyTable(rows)], { type: "text/csv" }),
              "操作记录.csv",
            )
          }
        >
          导出记录 CSV
        </button>
        <div className="recent">
          {recent.length
            ? recent.map((e, i) => (
                <div key={i}>
                  {e.name} · {e.event}
                  <small>
                    {e.id}　{beijing(e.at)} 北京时间
                  </small>
                </div>
              ))
            : "暂无操作记录"}
        </div>
      </details>
    </article>
  );
}
