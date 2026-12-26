import { CircleEditor } from "./CircleEditor";
import {
  fingerprint,
  print,
  original,
  tagged,
  similar,
  maxBytes,
  type Print,
} from "./photos";
import {
  remembered,
  savedSession,
  persistSession,
  readCode,
  forget,
} from "./device";
import { api, currentSession, restoreSession } from "./api";
import { createRoot } from "react-dom/client";
function Proof({
  file,
  small = false,
  prints,
}: {
  file: string;
  small?: boolean;
  prints?: Map<string, Print>;
}) {
  const [src, set] = useState(""),
    [err, E] = useState(false),
    [zoom, Z] = useState(false);
  useEffect(() => {
    let alive = true,
      url = "";
    api("image", { key: file })
      .then((r) => r.blob())
      .then(async (b) => {
        if (!alive) return;
        set((url = URL.createObjectURL(b)));
        if (prints) {
          try {
            const hash = await original(b);
            if (!alive) return;
            prints.set(file, { hash });
            const img = new Image();
            img.src = url;
            await img.decode();
            if (alive) prints.set(file, print(img, hash));
          } catch {
            if (alive && !prints.has(file)) prints.set(file, { hash: "" });
          }
        }
      })
      .catch(() => {
        if (alive) {
          prints?.set(file, { hash: "" });
          E(true);
        }
      });
    return () => {
      alive = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [file]);
  return err ? (
    <p>读取失败，请刷新重试</p>
  ) : !src ? (
    <small>读取中…</small>
  ) : (
    <>
      <img
        loading="lazy"
        decoding="async"
        width={small ? "100" : "100%"}
        src={src}
        alt="证明材料"
        onClick={() => Z(true)}
      />
      {zoom && (
        <div className="zoom" onClick={() => Z(false)}>
          <img src={src} alt="点击关闭" />
        </div>
      )}
    </>
  );
}
function label(meta, keys) {
  if (meta?.kind === "extra")
    return "补充截图 · 关联第 " + (keys.indexOf(meta.parent) + 1) + " 张";
  if (meta?.kind === "team")
    return "团队证明 · " + meta.team + " · " + meta.role;
  return "个人证明";
}
function Gallery({ row }) {
  const [show, S] = useState(false);
  const keys: string[] = JSON.parse(row.files),
    meta = row.materials || {};
  const groups = keys
    .filter((k) => meta[k]?.kind !== "extra")
    .map((k) =>
      [k, ...keys.filter((t) => meta[t]?.parent === k)].sort(
        (a, b) => keys.indexOf(a) - keys.indexOf(b),
      ),
    );
  return (
    <>
      <button onClick={() => S(!show)}>
        {show ? "收起图片" : "查看全部证明"} · {JSON.parse(row.files).length} 张
      </button>
      {show && (
        <div>
          {groups.map((group) => (
            <div className="bundle" key={group[0]}>
              {group.map((file) => (
                <div key={file}>
                  <small>
                    第 {keys.indexOf(file) + 1} 张 · {label(meta[file], keys)}
                  </small>
                  <Proof file={file} small />
                </div>
              ))}
            </div>
          ))}
        </div>
      )}
    </>
  );
}
("use client");
import { Manage } from "./manage";
import { beijing, events, list, save } from "./backup";
import { useState, useEffect, useRef } from "react";
import {
  BookOpenCheck,
  ImagePlus,
  ArrowRight,
  LockKeyhole,
  Check,
  Users,
  FileDown,
  FolderOpen,
  Plus,
  Minus,
} from "lucide-react";
const MAX_IMAGES = 50;
type Pic = {
  signature: Print;
  kind?: "personal" | "extra" | "team";
  parent?: string;
  team?: string;
  role?: string;
  src: string;
  width: number;
  height: number;
  x?: number;
  y?: number;
  r: number;
};
async function jpeg(p: Pic) {
  const m = new Image();
  m.src = p.src;
  await m.decode();
  const c = document.createElement("canvas"),
    s = Math.min(1, 2200 / Math.max(m.width, m.height));
  c.width = m.width * s;
  c.height = m.height * s;
  const ctx = c.getContext("2d")!;
  ctx.drawImage(m, 0, 0, c.width, c.height);
  if (p.kind !== "extra") {
    ctx.strokeStyle = "#ff1628";
    ctx.lineWidth = Math.max(2, c.width * 0.005);
    ctx.beginPath();
    ctx.ellipse(
      p.x! * c.width,
      p.y! * c.height,
      p.r * c.width,
      p.r * c.width * 0.5,
      0,
      0,
      7,
    );
    ctx.stroke();
  }
  for (const q of [0.87, 0.76, 0.66, 0.56, 0.45, 0.32]) {
    const result = await new Promise<Blob>((resolve, reject) =>
      c.toBlob((b) => (b ? resolve(b) : reject()), "image/jpeg", q),
    );
    if (
      result.size <= 320 * 1024 ||
      (q <= 0.56 && result.size <= 1048576 - 100)
    ) {
      c.width = 0;
      c.height = 0;
      m.removeAttribute("src");
      return tagged(result, p.signature.hash);
    }
  }
  throw Error("压缩后仍超过 1 MB，请裁剪后再试");
}
export default function Portal({ admin }: { admin: boolean }) {
  const [data, D] = useState<any>({}),
    [pics, P] = useState<Pic[]>([]),
    [busy, B] = useState(false),
    [msg, M] = useState(""),
    [q, Q] = useState(""),
    [filter, T] = useState("全部");
  const [initial] = useState(() => savedSession());
  const [offline, Offline] = useState(false);
  const [restoring, Restoring] = useState(!!initial);
  const [saved, Saved] = useState(() => !!initial || (!admin && remembered()));
  const [edit, setEdit] = useState(saved);
  const [remember, Remember] = useState(!admin);
  const [missing, Missing] = useState(false);
  const [saveFailed, SaveFailed] = useState(false);
  function saveLogin() {
    const ok = persistSession(currentSession());
    Saved(ok);
    SaveFailed(!ok);
  }
  function clearDevice() {
    if (
      !confirm(
        admin
          ? "将退出管理端，下次需要重新验证班长身份。确定继续吗？"
          : "清除后需凭修改码再次进入。已提交的材料会保留，确定继续吗？",
      )
    )
      return;
    if (!forget()) {
      M("清除失败，请在浏览器中清除本站数据");
      return;
    }
    if (data.row || data.rows) {
      void act("logout");
      return;
    }
    Saved(false);
    Remember(false);
    M("已忘记此设备");
  }
  const [receipt, setReceipt] = useState("");
  const invite = location.hash.slice(1).split(/[?&]/)[0];
  const [now, N] = useState(0);

  const savedPrints = useRef(new Map<string, Print>());
  const [review, setReview] = useState(false);
  const reviewBox = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!review) return;
    const modal = reviewBox.current!;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    if (modal.showModal) modal.showModal();
    else modal.setAttribute("open", "");
    return () => {
      modal.close?.();
      document.body.style.overflow = previous;
    };
  }, [review]);
  const [editing, setEditing] = useState<number | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const targetProof = useRef("");
  function pick(parent = "") {
    targetProof.current = parent;
    picker.current?.click();
  }
  const [keep, K] = useState<string[]>([]);
  const total = keep.length + pics.length,
    row = data.row,
    stamp = row?.stamp || "";
  const state = (r) =>
    !r.files
      ? "未提交"
      : r.returned
        ? "退回修改"
        : r.score == null
          ? "待审核"
          : "已评分";
  const rows = data.rows || [],
    closed = data.deadline && now >= Date.parse(data.deadline);
  const choices = [...keep, ...pics.map((p) => p.src)]
    .map((key, i) => ({
      key,
      n: i + 1,
      kind:
        i < keep.length
          ? row?.materials?.[key]?.kind
          : pics[i - keep.length].kind,
    }))
    .filter((x) => !x.kind || x.kind === "personal");
  const entries = [
    ...keep.map((key) => ({ key, meta: row?.materials?.[key], i: -1 })),
    ...pics.map((p, i) => ({ key: p.src, meta: p, i })),
  ];
  const groups = entries
    .filter((e) => e.meta?.kind !== "extra")
    .map((main) => ({
      main,
      extras: entries.filter(
        (e) => e.meta?.kind === "extra" && e.meta.parent === main.key,
      ),
    }));
  const teams = groups.filter(({ main }) => main.meta?.kind === "team").length;
  function problem(p: Pic) {
    if (p.kind === "extra")
      return choices.some((x) => x.key === p.parent)
        ? ""
        : "请删除此图片截图，再从姓名页下方添加";
    if (p.kind === "team")
      return p.x == null
        ? "请圈出团队名称"
        : !p.team?.trim() || !p.role?.trim()
          ? "请填写团队名称和本人身份"
          : "";
    return p.x == null ? "请圈出本人姓名" : "";
  }
  const errors = pics.map(problem);
  async function load(action = admin ? "list" : "mine") {
    const v = await api(action);
    N(v.serverTime);
    D({ ...v, offset: v.serverTime - Date.now() });
    if (v.row) K(JSON.parse(v.row.files || "[]"));
  }
  useEffect(() => {
    if (!data.rows && !data.row) return;
    const t = setTimeout(() => location.reload(), 7200000);
    return () => clearTimeout(t);
  }, [!!data.rows, !!data.row]);
  useEffect(() => {
    async function start() {
      if (initial) {
        restoreSession(initial);
        try {
          await load();
          return;
        } catch (e) {
          restoreSession("");
          if (/登录失效|会话已失效/.test(e.message)) {
            if (savedSession() === initial) forget();
            M(
              admin
                ? "登录已过期，请重新验证班长身份。"
                : "登录已失效，请使用修改码重新验证。",
            );
          } else {
            Offline(true);
            return;
          }
          Saved(false);
        } finally {
          Restoring(false);
        }
      }
      await load("info");
    }
    start().catch(() => Offline(true));
  }, []);
  useEffect(() => {
    const t = setInterval(() => N(Date.now() + (data.offset || 0)), 1000);
    return () => clearInterval(t);
  }, [data.offset]);
  async function act(
    action: string,
    form?: HTMLFormElement,
    id = "",
    confirmed = false,
  ) {
    if (busy) return;
    B(true);
    M("");
    try {
      const values: Record<string, FormDataEntryValue> = {};
      new FormData(form).forEach((value, key) => {
        values[key] = value;
      });
      if (action === "logout") {
        if (savedSession() === currentSession()) forget();
        savedPrints.current.clear();
        const closing = api("logout");
        restoreSession("");
        pics.forEach((p) => URL.revokeObjectURL(p.src));
        P([]);
        K([]);
        Saved(false);
        Remember(false);
        Missing(false);
        SaveFailed(false);
        setEdit(false);
        setReceipt("");
        Q("");
        T("全部");
        D({
          serverTime: data.serverTime,
          deadline: data.deadline,
          offset: data.offset,
          demo: data.demo,
        });
        await closing;
        return;
      }
      if (action === "student" || action === "login") {
        const name = String(values.name).trim(),
          sid = String(values.id).trim();
        const typed = String(values.code || "").trim();
        const auto = !admin && !typed && saved ? await readCode(sid, name) : "";
        const first = !admin && !edit && !closed && !auto;
        if (!first && !typed && !auto)
          throw Error("未找到匹配记录，请核对姓名和学号，或输入修改码。");
        try {
          await api(action, {
            id: sid,
            name,
            code: typed || auto,
            remember,
            first,
            invite,
          });
        } catch (e) {
          if (auto && e.message.includes("凭证")) {
            setEdit(true);
            throw Error("本机保存的修改码已失效，请输入最新修改码。");
          }
          throw e;
        }
        if (!first && remember) saveLogin();
        await load();
      } else if (action === "send") {
        if (closed) throw Error("已截止");
        if (!total) throw Error("请先添加证明图片");

        if (pics.length && keep.some((k) => !savedPrints.current.has(k))) {
          throw Error("已交照片尚未加载完成，请稍后再提交，以便检查重复");
        }
        const duplicate = pics.findIndex((p) =>
          keep.some(
            (k) => savedPrints.current.get(k)?.hash === p.signature.hash,
          ),
        );
        if (duplicate >= 0)
          throw Error(
            "第 " +
              (keep.length + duplicate + 1) +
              " 张与已交照片重复，请移除后再提交",
          );
        const unmarked = errors.findIndex(Boolean);
        if (unmarked >= 0) {
          Missing(true);
          requestAnimationFrame(() =>
            document
              .getElementById("proof-" + unmarked)
              ?.scrollIntoView({ block: "start", behavior: "smooth" }),
          );
          return;
        }
        if (!confirmed) {
          setReview(true);
          return;
        }
        const files = [...keep];
        for (const [i, p] of pics.entries()) {
          M("正在上传 " + (i + 1) + " / " + pics.length);
          files.push((await api("upload", { stamp }, await jpeg(p))).key);
        }
        const materials = {};
        pics.forEach((p, i) => {
          const key = files[keep.length + i];
          if (p.kind === "extra")
            materials[key] = {
              kind: "extra",
              parent: files[choices.find((x) => x.key === p.parent)!.n - 1],
            };
          if (p.kind === "team")
            materials[key] = {
              kind: "team",
              team: p.team.trim(),
              role: p.role.trim(),
            };
        });
        const result = await api("send", { stamp, files, materials, remember });
        if (result.editCode) {
          setReceipt(result.editCode);
          SaveFailed(false);
          if (remember) saveLogin();
          window.scrollTo(0, 0);
        }
        M("");
        pics.forEach((p) => URL.revokeObjectURL(p.src));
        P([]);
        Missing(false);
        await load();
        if (!result.editCode) M("提交成功，修改码保持不变");
      } else {
        const res = await api(action, { ...values, id });
        if (action === "renew")
          prompt("新修改码仅显示一次，请私发给本人", res.token);
        await load();
        M("已保存");
      }
    } catch (e) {
      M(e.message || "连接失败，请重试");
    } finally {
      B(false);
    }
  }
  if (offline)
    return (
      <main>
        <article role="alert">
          <h2>暂时连不上材料系统</h2>
          <p>
            请检查网络，或在移动数据和 Wi-Fi 之间切换后重试。无需清除微信缓存。
          </p>
          <button className="primary" onClick={() => location.reload()}>
            重新连接
          </button>
        </article>
      </main>
    );
  if (restoring)
    return (
      <main>
        <article role="status">正在验证登录信息…</article>
      </main>
    );
  function editPicture(i: number, patch: Partial<Pic>) {
    P(pics.map((p, j) => (i === j ? { ...p, ...patch } : p)));
  }
  function download() {
    save(new Blob([list(rows)], { type: "text/csv" }), "班级附加分.csv");
  }
  return (
    <>
      {review && (
        <dialog
          className="reviewBox"
          ref={reviewBox}
          aria-labelledby="reviewTitle"
          onCancel={(e) => {
            e.preventDefault();
            setReview(false);
          }}
        >
          <div className="reviewCard">
            <h2 id="reviewTitle">确认提交材料？</h2>
            <p className="reviewTotal">
              共 {groups.length} 项活动证明，{total} 张图片
            </p>
            <dl>
              <div>
                <dt>个人证明</dt>
                <dd>{groups.length - teams} 张</dd>
              </div>
              <div>
                <dt>团队证明</dt>
                <dd>{teams} 张</dd>
              </div>
              <div>
                <dt>补充截图</dt>
                <dd>{total - groups.length} 张</dd>
              </div>
            </dl>
            <p>
              请检查材料是否完整，姓名或队名是否圈对。
              {stamp && "本次提交将替换原记录并重新审核。"}
            </p>
            {closed && <p role="alert">已截止，无法提交。</p>}
            <div className="reviewActions">
              <button type="button" onClick={() => setReview(false)}>
                返回检查
              </button>
              <button
                type="button"
                className="primary"
                disabled={busy || !!closed}
                onClick={() => {
                  setReview(false);
                  act("send", undefined, "", true);
                }}
              >
                确认提交
              </button>
            </div>
          </div>
        </dialog>
      )}
      {editing != null && pics[editing] && (
        <CircleEditor
          photo={pics[editing]}
          target={
            pics[editing].kind === "team" ? "团队名称" : "「" + row.name + "」"
          }
          close={(point) => {
            if (point) editPicture(editing, point);
            setEditing(null);
          }}
        />
      )}
      <header>
        <strong>
          <BookOpenCheck /> 班级手册
        </strong>
        {data.rows || row ? (
          <button disabled={busy} onClick={() => act("logout")}>
            {admin ? "退出登录" : "退出 / 切换账号"}
          </button>
        ) : (
          <small>{admin ? "班长专用" : "学生端"}</small>
        )}
      </header>
      <main>
        <section>
          <div>
            <small>{admin ? "班级管理" : "期末材料收集"}</small>
            <h1>
              {admin
                ? data.rows
                  ? "审核与统计"
                  : "班长登录"
                : "附加分证明提交"}
            </h1>
            <p>
              {admin
                ? data.rows
                  ? "核对证明图片，登记每位同学的总分。"
                  : "使用独立管理凭证登录。"
                : "填写个人信息，上传图片并圈出姓名。"}
            </p>
          </div>
          <aside aria-hidden>
            <i />
            <i />
            <b>✓</b>
          </aside>
        </section>
        {data.demo && (
          <p className="tip">模拟测试中，请勿填写真实信息或上传真实材料。</p>
        )}
        {receipt && (
          <article role="status">
            <h2>
              <Check />
              提交成功，请保存修改码
            </h2>
            <code style={{ userSelect: "all" }}>{receipt}</code>
            <p>
              {saved
                ? "本浏览器已记住你，30 天内再次打开可直接查看材料。"
                : "本次未记住设备。"}
              请截图或复制保存，换设备、换浏览器或清除缓存后需要此码。
            </p>
            <button
              type="button"
              className="primary"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(receipt);
                  M("修改码已复制");
                } catch {
                  prompt("长按复制修改码", receipt);
                }
              }}
            >
              复制修改码
            </button>
          </article>
        )}
        {saveFailed && (
          <p className="tip">浏览器未能保存登录状态，下次请重新验证。</p>
        )}
        {saved && (
          <div className="device">
            <span>
              {row || data.rows
                ? "本浏览器已开启自动登录"
                : "旧版已记住修改码，请再验证一次"}
            </span>
            <button type="button" disabled={busy} onClick={clearDevice}>
              忘记此设备
            </button>
          </div>
        )}
        {msg && (
          <output role="status" onClick={() => M("")}>
            {msg}　×
          </output>
        )}
        {!admin && data.deadline && (
          <div className="notice">
            {closed ? "已截止 · 仅可凭码查看" : "提交与修改截止"}　
            {beijing(data.deadline).slice(0, 16)}（北京时间）
          </div>
        )}

        {!data.rows && !row ? (
          <article>
            <h2>
              <LockKeyhole size={20} />
              {admin ? "验证班长身份" : "填写个人信息"}
            </h2>
            {!admin && (
              <>
                <nav>
                  {["首次提交", "查看或修改"].map((label, i) => (
                    <button
                      key={label}
                      type="button"
                      disabled={busy || (!i && !!closed)}
                      className={!!i === !!(edit || closed) ? "on" : ""}
                      onClick={() => {
                        setEdit(!!i);
                        M("");
                      }}
                    >
                      {label}
                    </button>
                  ))}
                </nav>
                <p className="tip">
                  有本人姓名就圈姓名，奖状只有队名就圈队名。同一活动有多页时，先加姓名页，再在下方补图。
                </p>
              </>
            )}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                act(admin ? "login" : "student", e.currentTarget);
              }}
            >
              <div className="grid">
                <label>
                  真实姓名
                  <input name="name" required placeholder="请输入本人姓名" />
                </label>
                <label>
                  完整学号
                  <input
                    name="id"
                    required
                    inputMode="numeric"
                    pattern="[0-9]{11}"
                    maxLength={11}
                    placeholder="11 位学号"
                  />
                </label>
              </div>
              {(admin || edit || closed) && (
                <label>
                  {admin
                    ? "管理凭证"
                    : saved
                      ? "个人修改码（本机可留空）"
                      : "个人修改码"}
                  <input
                    required={admin || !saved}
                    type="password"
                    name="code"
                    autoComplete="off"
                    placeholder={
                      admin
                        ? "请输入独立管理凭证"
                        : saved
                          ? "留空自动使用本机记录"
                          : "请输入首次提交后生成的修改码"
                    }
                  />
                </label>
              )}
              <p>
                {admin
                  ? "仅在私人设备上开启自动登录。其他能使用这个浏览器的人也可以查看全班材料。"
                  : edit || closed
                    ? saved
                      ? "输入姓名和完整学号即可自动验证。修改码已重置时请填写新码。"
                      : "换设备或首次使用此浏览器，请输入修改码。遗失请联系班长重置。"
                    : invite
                      ? "首次提交不用填码。提交成功后会生成个人修改码，请截图保存。"
                      : "首次提交请从班群的完整收集链接进入。已提交的同学可选择「查看或修改」。"}
              </p>
              {admin ? (
                <label className="remember">
                  <input
                    type="checkbox"
                    checked={remember}
                    disabled={busy}
                    onChange={(e) => Remember(e.target.checked)}
                  />
                  记住此浏览器，30 天内自动登录
                </label>
              ) : (
                <label className="remember">
                  <input
                    type="checkbox"
                    aria-describedby="remember-help"
                    checked={remember}
                    disabled={busy}
                    onChange={(e) => {
                      if (!e.target.checked && saved) clearDevice();
                      else Remember(e.target.checked);
                    }}
                  />
                  这是我的常用设备，记住我
                </label>
              )}
              {!admin && (
                <p id="remember-help">
                  <small>
                    勾选后，30
                    天内用同一浏览器打开可直接进入，无需再填姓名、学号和修改码。微信里提交的请仍从微信打开。其他能使用此浏览器的人也能查看和修改材料，请仅在私人设备上勾选。
                  </small>
                </p>
              )}
              <button
                className="primary"
                disabled={
                  busy ||
                  !data.serverTime ||
                  (!admin && !edit && !closed && !invite)
                }
              >
                {busy
                  ? "验证中…"
                  : !data.serverTime
                    ? "正在连接…"
                    : admin
                      ? "进入班长管理"
                      : edit || closed
                        ? "进入我的材料"
                        : "验证并上传图片"}
              </button>
            </form>
          </article>
        ) : admin ? (
          <>
            <Manage
              data={data}
              closed={closed}
              load={load}
              busy={busy}
              lock={B}
              notify={M}
            />
            <article>
              <h2>
                <FolderOpen /> 班级名单 · {rows.length} 人
              </h2>
              <p>
                发到班群时，请点下方按钮复制学生链接。请勿转发浏览器里的管理网址。
              </p>
              <button
                disabled={busy}
                onClick={() => {
                  const link =
                    new URL("../", location.href).href + "#" + data.invite;
                  Promise.resolve()
                    .then(() => navigator.clipboard.writeText(link))
                    .then(() => M("收集链接已复制"))
                    .catch(() => prompt("复制链接", link));
                }}
              >
                复制学生收集链接
              </button>{" "}
              <button onClick={download}>
                <FileDown size={17} />
                导出 CSV
              </button>{" "}
              <button
                disabled={busy}
                onClick={() =>
                  load()
                    .then(() => M("已刷新"))
                    .catch(() => M("刷新失败"))
                }
              >
                刷新
              </button>
              <input
                placeholder="搜索姓名或学号"
                value={q}
                onChange={(e) => Q(e.target.value)}
              />
              {["全部", "未提交", "待审核", "退回修改", "已评分"].map((t) => (
                <button
                  key={t}
                  className={filter === t ? "on" : ""}
                  onClick={() => T(t)}
                >
                  {t}{" "}
                  {rows.filter((r) => t === "全部" || state(r) === t).length}
                </button>
              ))}
              {rows
                .filter(
                  (r) =>
                    (r.name + r.id).includes(q) &&
                    (filter === "全部" || filter === state(r)),
                )
                .map((r) => (
                  <details key={r.id}>
                    <summary>
                      {r.name} · {r.id}　{state(r)} {r.score}
                    </summary>
                    {r.files && (
                      <>
                        <p>
                          最后提交于 {beijing(r.submitted)}（北京时间） ·
                          点击图片放大
                        </p>
                        <Gallery row={r} />
                        <form
                          key={r.stamp}
                          onSubmit={(e) => {
                            e.preventDefault();
                            act("score", e.currentTarget, r.id);
                          }}
                        >
                          <input type="hidden" name="stamp" value={r.stamp} />
                          <label>
                            核定总分
                            <input
                              required
                              name="score"
                              type="number"
                              min="0"
                              max="99999"
                              step=".01"
                              defaultValue={r.score ?? ""}
                            />
                          </label>
                          <label>
                            给同学的备注或退回原因
                            <textarea
                              name="note"
                              maxLength={500}
                              defaultValue={r.note}
                            />
                          </label>
                          <button className="on" disabled={busy}>
                            保存评分
                          </button>
                          <button
                            disabled={busy}
                            type="button"
                            onClick={(e) =>
                              act("return", e.currentTarget.form, r.id)
                            }
                          >
                            退回修改
                          </button>
                        </form>
                      </>
                    )}
                    {r.files && (
                      <button
                        disabled={busy}
                        onClick={() =>
                          confirm(
                            "确认已核实本人身份？原修改码和登录会话将失效。",
                          ) && act("renew", undefined, r.id)
                        }
                      >
                        重置修改码
                      </button>
                    )}
                    {events(r)
                      .reverse()
                      .map((entry, i) => (
                        <p key={i}>
                          {beijing(entry.at)} · {entry.event}
                        </p>
                      ))}
                  </details>
                ))}
            </article>
          </>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              act("send");
            }}
          >
            <article>
              <h2>
                {row.name} · {state(row)}{" "}
                {row.score != null ? row.score + " 分" : ""}
              </h2>
              {row.note && <p className="tip">班长备注　{row.note}</p>}
              {row.submitted && (
                <small>最后提交于 {beijing(row.submitted)}（北京时间）</small>
              )}
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  if (
                    !pics.length &&
                    keep.length === JSON.parse(row.files || "[]").length
                  )
                    load().catch((e) => M(e.message));
                  else M("请先保存变更");
                }}
              >
                刷新状态
              </button>
            </article>

            <article className="materials">
              <h2>证明材料</h2>
              {!closed && (
                <div className="addBar">
                  <button
                    type="button"
                    className="primary"
                    disabled={busy || total >= MAX_IMAGES}
                    onClick={() => pick()}
                  >
                    <ImagePlus size={22} />
                    {total >= MAX_IMAGES ? "已达照片上限" : "添加新的活动证明"}
                    <span>
                      {total} / {MAX_IMAGES}
                    </span>
                  </button>
                </div>
              )}
              {!closed && total < MAX_IMAGES && (
                <input
                  hidden
                  ref={picker}
                  type="file"
                  multiple
                  accept="image/*"
                  disabled={busy}
                  onChange={async (e) => {
                    const parent = targetProof.current;
                    targetProof.current = "";
                    const files = Array.from(e.target.files || []);
                    e.target.value = "";
                    if (!files.length) return;
                    B(true);
                    M("");
                    const selected = [
                      ...keep.map((k) => savedPrints.current.get(k)),
                      ...pics.map((p) => p.signature),
                    ];
                    const warnings: string[] = [];
                    if (keep.some((k) => !savedPrints.current.get(k)?.sample))
                      warnings.push("部分已交照片未读完，暂时无法完整比对");
                    const candidates: {
                      file: File;
                      hash: string;
                      index: number;
                    }[] = [];
                    const known = new Set(
                      selected.map((x) => x?.hash).filter(Boolean),
                    );
                    let added = 0;
                    try {
                      for (const [index, file] of files.entries()) {
                        if (file.size > maxBytes) {
                          warnings.push(
                            "所选第 " + (index + 1) + " 张超过 30 MB，已跳过",
                          );
                          continue;
                        }
                        M("正在检查 " + (index + 1) + " / " + files.length);
                        try {
                          const hash = await fingerprint(file);
                          if (
                            known.has(hash) ||
                            keep.some(
                              (k) => savedPrints.current.get(k)?.hash === hash,
                            )
                          ) {
                            warnings.push(
                              "所选第 " + (index + 1) + " 张重复，已跳过",
                            );
                            continue;
                          }
                          known.add(hash);
                          candidates.push({ file, hash, index });
                        } catch {
                          warnings.push("第 " + (index + 1) + " 张无法读取");
                        }
                      }
                      if (candidates.length + total > MAX_IMAGES)
                        return M(
                          "每人最多 50 张，还能添加 " +
                            (MAX_IMAGES - total) +
                            " 张，请重新选择",
                        );
                      for (const { file, hash, index } of candidates) {
                        M("正在读取 " + (index + 1) + " / " + files.length);
                        const image = new Image();
                        try {
                          image.src = URL.createObjectURL(file);
                          await image.decode();
                          if (Math.max(image.width, image.height) > 2200) {
                            const c = document.createElement("canvas"),
                              s = 2200 / Math.max(image.width, image.height);
                            c.width = image.width * s;
                            c.height = image.height * s;
                            c.getContext("2d")!.drawImage(
                              image,
                              0,
                              0,
                              c.width,
                              c.height,
                            );
                            URL.revokeObjectURL(image.src);
                            image.src = URL.createObjectURL(
                              await new Promise<Blob>((ok, fail) =>
                                c.toBlob(
                                  (b) => (b ? ok(b) : fail()),
                                  "image/jpeg",
                                  0.94,
                                ),
                              ),
                            );
                            await image.decode();
                          }
                          const signature = print(image, hash);
                          const compare = [
                            ...keep.map((k) => savedPrints.current.get(k)),
                            ...selected.slice(keep.length),
                          ];
                          if (compare.some((x) => x?.hash === hash)) {
                            warnings.push(
                              "所选第 " + (index + 1) + " 张重复，已跳过",
                            );
                            continue;
                          }
                          const match = compare.findIndex(
                            (x) => x && similar(x, signature),
                          );
                          if (match >= 0)
                            warnings.push(
                              "所选第 " +
                                (index + 1) +
                                " 张与第 " +
                                (match + 1) +
                                " 张相似，已保留，请核对是否重复",
                            );
                          selected.push(signature);
                          const pic: Pic = {
                            signature,
                            kind: parent ? "extra" : "personal",
                            parent,
                            src: image.src,
                            width: image.width,
                            height: image.height,
                            r: 0.12,
                          };
                          image.removeAttribute("src");
                          P((old) => [...old, pic]);
                          added++;
                        } catch {
                          warnings.push(
                            "所选第 " + (index + 1) + " 张读取失败，已跳过",
                          );
                        } finally {
                          if (image.hasAttribute("src"))
                            URL.revokeObjectURL(image.src);
                        }
                      }
                      M(
                        warnings.slice(0, 3).join("；") +
                          (warnings.length > 3
                            ? "（共 " + warnings.length + " 条提醒）"
                            : ""),
                      );
                    } finally {
                      B(false);
                      if (added)
                        requestAnimationFrame(() =>
                          document
                            .getElementById("proof-" + pics.length)
                            ?.scrollIntoView({ block: "start" }),
                        );
                    }
                  }}
                />
              )}
              {!closed && (
                <p className="guide">
                  每张不超过 30
                  MB，重复照片会提示。不同活动可以一次选多张，每张默认算一项活动。同一活动有多页时，先选有姓名的那张，再在它下方补图。
                </p>
              )}
              {stamp && !closed && (
                <p>删除或补交后，请点底部「保存修改并提交审核」。</p>
              )}
              {groups.map(({ main, extras }, n) => {
                const previous =
                  n > 0 && groups[n - 1].main.meta?.kind !== "team"
                    ? groups[n - 1].main
                    : null;
                return (
                  <div className="activity" key={main.key}>
                    <div className="activityTitle">
                      第 {n + 1} 项活动证明
                      <small>{extras.length + 1} 张</small>
                    </div>
                    {[main, ...extras].map(({ key: k, i, meta }, j) => {
                      const extra = j > 0;
                      if (i < 0)
                        return (
                          <div key={k} className="savedProof">
                            <p>
                              {extra ? "补充截图" : label(meta, keep)} · 已交
                            </p>
                            <Proof file={k} prints={savedPrints.current} />
                            {!closed && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => {
                                  if (!extra && extras.length)
                                    return M("请先移除本活动的补充截图");
                                  K(keep.filter((t) => t !== k));
                                }}
                              >
                                删除此图片
                              </button>
                            )}
                          </div>
                        );
                      const p = pics[i];
                      return (
                        <div
                          key={p.src}
                          id={"proof-" + i}
                          className={
                            "proof " + (errors[i] ? "pending" : "marked")
                          }
                        >
                          {!extra && (
                            <div className="types">
                              {[
                                ["personal", "有本人姓名"],

                                ["team", "仅有团队名称"],
                              ].map(([kind, name]) => (
                                <button
                                  key={kind}
                                  type="button"
                                  disabled={busy}
                                  aria-pressed={(p.kind || "personal") === kind}
                                  onClick={() => {
                                    if (kind === "team" && extras.length)
                                      return M(
                                        "请先移除本活动的补充截图，再切换到「仅有团队名称」",
                                      );
                                    if ((p.kind || "personal") !== kind)
                                      editPicture(i, {
                                        kind: kind as Pic["kind"],
                                        parent: "",
                                        x: undefined,
                                        y: undefined,
                                      });
                                  }}
                                >
                                  {name}
                                </button>
                              ))}
                            </div>
                          )}
                          <div
                            className="hint"
                            role={missing && errors[i] ? "alert" : undefined}
                          >
                            第 {keep.length + i + 1} 张 ·{" "}
                            {errors[i] ||
                              (p.kind === "extra"
                                ? "补充截图"
                                : p.kind === "team"
                                  ? "已圈队名"
                                  : "已圈名")}
                            <span>
                              {p.kind === "extra"
                                ? "与上面的姓名页一起提交，不用圈名。"
                                : p.kind === "team"
                                  ? "奖状只有队名时，请圈出队名，填写团队名称和本人身份。如果奖状上有你的姓名，请选「有本人姓名」。"
                                  : p.x == null
                                    ? "点图全屏，圈出「" + row.name + "」"
                                    : "点图全屏调整红圈"}
                            </span>
                          </div>
                          {p.kind === "team" && (
                            <div className="grid relation">
                              <label>
                                团队名称
                                <input
                                  disabled={busy}
                                  maxLength={40}
                                  placeholder="按奖状填写"
                                  value={p.team || ""}
                                  onChange={(e) =>
                                    editPicture(i, { team: e.target.value })
                                  }
                                />
                              </label>
                              <label>
                                本人身份
                                <input
                                  disabled={busy}
                                  maxLength={30}
                                  placeholder="如队员、队长"
                                  value={p.role || ""}
                                  onChange={(e) =>
                                    editPicture(i, { role: e.target.value })
                                  }
                                />
                              </label>
                            </div>
                          )}
                          <div
                            role={extra ? undefined : "button"}
                            tabIndex={extra ? undefined : 0}
                            aria-label={extra ? undefined : "全屏圈选"}
                            onKeyDown={(e) => {
                              if (
                                !busy &&
                                !extra &&
                                (e.key === "Enter" || e.key === " ")
                              ) {
                                e.preventDefault();
                                setEditing(i);
                              }
                            }}
                            className="photo"
                            onClick={(e) => {
                              if (busy || p.kind === "extra") return;
                              setEditing(i);
                            }}
                          >
                            <img
                              loading="lazy"
                              decoding="async"
                              style={{ aspectRatio: p.width + "/" + p.height }}
                              src={p.src}
                              alt={
                                p.kind === "extra"
                                  ? "补充截图"
                                  : p.kind === "team"
                                    ? "点队名画圈"
                                    : "点姓名画圈"
                              }
                            />
                            {p.x != null && (
                              <div
                                style={{
                                  left: p.x * 100 + "%",
                                  top: p.y! * 100 + "%",
                                  width: p.r * 200 + "%",
                                }}
                              />
                            )}
                          </div>
                          <button
                            type="button"
                            hidden={p.kind === "extra"}
                            disabled={busy || p.x == null}
                            onClick={() =>
                              editPicture(i, { r: Math.max(0.02, p.r - 0.02) })
                            }
                          >
                            <Minus size={16} />
                            缩小圈
                          </button>
                          <button
                            type="button"
                            hidden={p.kind === "extra"}
                            disabled={busy || p.x == null}
                            onClick={() =>
                              editPicture(i, { r: Math.min(0.45, p.r + 0.02) })
                            }
                          >
                            <Plus size={16} />
                            放大圈
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => {
                              if (!extra && extras.length)
                                return M("请先移除本活动的补充截图");
                              URL.revokeObjectURL(p.src);
                              P(pics.filter((x) => x !== p));
                            }}
                          >
                            删除此图片
                          </button>

                          {extra ? (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                editPicture(i, { kind: "personal", parent: "" })
                              }
                            >
                              改为独立的活动证明
                            </button>
                          ) : (
                            previous &&
                            !extras.length &&
                            p.kind !== "team" &&
                            p.x == null && (
                              <button
                                className="merge"
                                type="button"
                                disabled={busy}
                                onClick={() =>
                                  editPicture(i, {
                                    kind: "extra",
                                    parent: previous.key,
                                  })
                                }
                              >
                                这是上一项活动的补充截图
                              </button>
                            )
                          )}
                        </div>
                      );
                    })}
                    {!closed &&
                      main.meta?.kind !== "team" &&
                      total < MAX_IMAGES && (
                        <div className="extraHelp">
                          <p>
                            <b>一张截图无法完整证明这项活动？</b>
                          </p>
                          <p>
                            把同一活动的其他截图加在这里，和上面的姓名页一起提交。
                          </p>
                          <details>
                            <summary>查看志愿活动示例</summary>
                            <p>
                              第一页是活动介绍，第二页的名单里有你。先上传第二页并圈出姓名，再点下方按钮补上第一页。
                            </p>
                          </details>
                          <button
                            type="button"
                            className="addExtra"
                            disabled={busy}
                            onClick={() => pick(main.key)}
                          >
                            <Plus size={18} />
                            添加本次活动的补充截图
                          </button>
                          <small>
                            补充截图不用圈名。其他活动请点顶部蓝色按钮。
                          </small>
                        </div>
                      )}
                  </div>
                );
              })}
            </article>
            {!closed && missing && errors.some(Boolean) && (
              <p className="tip" role="alert">
                第 {errors.findIndex(Boolean) + keep.length + 1} 张：
                {errors.find(Boolean)}。还有 {errors.filter(Boolean).length}{" "}
                张待完善。
              </p>
            )}
            {!closed && (
              <button disabled={busy} className="primary">
                {busy ? "处理中…" : stamp ? "保存修改并提交审核" : "提交材料"}{" "}
                <ArrowRight size={19} />
              </button>
            )}
            <footer>
              <LockKeyhole size={14} /> 仅本人和班长可查看，请勿上传无关个人信息
            </footer>
          </form>
        )}
      </main>
    </>
  );
}

createRoot(document.getElementById("root")!).render(
  <Portal admin={location.pathname.includes("/admin/")} />,
);
