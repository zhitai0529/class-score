const { JSDOM } = require("jsdom"),
  assert = require("node:assert/strict"),
  fs = require("node:fs");
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(test) {
  for (let i = 0; i < 150; i++) {
    if (test()) return;
    await wait(50);
  }
  throw Error("Timed out waiting for UI");
}
const script = fs.readFileSync("docs/app.js", "utf8");
const name = "模拟学生",
  id = "00000000099",
  code = "a".repeat(32);
let mineToken,
  sent,
  lastLogin,
  scroll,
  uploads = 0;
async function page(saved, admin = false, existing = 0, adminToken = "") {
  const { window: w } = new JSDOM('<div id="root"></div>', {
    pretendToBeVisual: true,
    runScripts: "outside-only",
    url:
      "https://example.org/class-score/" + (admin ? "admin/" : "") + "#example",
  });
  Object.defineProperty(w, "crypto", { value: crypto });
  Object.assign(w, {
    Blob,
    TextEncoder,
    TextDecoder,
    scrollTo() {},
    confirm: () => true,
  });
  w.HTMLElement.prototype.scrollIntoView = function () {
    scroll = this.id;
  };
  w.HTMLElement.prototype.getBoundingClientRect = () => ({
    width: 400,
    height: 600,
    left: 0,
    top: 0,
  });
  w.HTMLImageElement.prototype.decode = async () => {};
  w.HTMLCanvasElement.prototype.getContext = () => ({
    drawImage() {},
    beginPath() {},
    ellipse() {},
    stroke() {},
  });
  w.HTMLCanvasElement.prototype.toBlob = (cb) => cb(new Blob(["sample"]));
  w.URL.createObjectURL = () => crypto.randomUUID();
  w.URL.revokeObjectURL = () => {};
  if (saved) w.localStorage.setItem("class-score:student:v2", saved);
  if (adminToken) w.localStorage.setItem("class-score:admin:v1", adminToken);
  w.fetch = async (url, opts) => {
    const a = url.split("/").pop();
    const result = { serverTime: Date.now() };
    if (a === "login") {
      lastLogin = JSON.parse(opts.body);
      result.token = "manager-token";
    }
    if (a === "list") {
      if (opts.headers["x-session"] !== "manager-token")
        return Response.json(
          { error: "登录失效，请重新验证" },
          { status: 403 },
        );
      result.rows = [];
    }
    if (a === "student") {
      lastLogin = JSON.parse(opts.body);
      result.token = "ok";
    }
    if (a === "mine") {
      mineToken = opts.headers["x-session"];
      if (mineToken === "expired")
        return Response.json(
          { error: "登录失效，请重新验证" },
          { status: 403 },
        );
    }
    if (a === "mine")
      result.row = {
        id,
        name,
        files: existing
          ? JSON.stringify(
              Array.from({ length: existing }, (_, i) => "old" + i),
            )
          : null,
      };
    if (a === "upload") result.key = "img" + ++uploads;
    if (a === "send") {
      sent = JSON.parse(opts.body);
      result.editCode = code;
    }
    return Response.json(result);
  };
  w.eval(script);
  await wait(100);
  const $ = (s) => w.document.querySelector(s);
  async function login() {
    $("[name=id]").value = id;
    $("[name=name]").value = name;
    $("form").requestSubmit();
    await until(() => $("input[type=file]"));
  }
  return { w, $, login };
}
async function mark(w, i) {
  const $ = (s) => w.document.querySelector(s);
  $("#proof-" + i + " .photo").click();
  await wait(6);
  const view = $(".circleEditor .photo");
  assert(view);
  view.dispatchEvent(
    new w.MouseEvent("click", { bubbles: true, clientX: 120, clientY: 300 }),
  );
  await wait(6);
  $(".circleEditor .finish").click();
  await wait(6);
  assert(!$(".circleEditor"));
}
(async () => {
  let { w, $, login } = await page();
  await login();
  assert(lastLogin.first);
  let input = $("input[type=file]");
  Object.defineProperty(input, "files", {
    value: [new Blob(["first"]), new Blob(["second"])],
  });
  input.dispatchEvent(new w.Event("change", { bubbles: true }));
  await wait(80);
  $("#proof-0 .photo").click();
  await wait(30);
  assert($(".finish").disabled);
  $(".editorTop button").click();
  await wait(20);
  assert(!$("#proof-0 .photo div"));
  await mark(w, 0);
  assert.equal($("#proof-0 .photo div").style.left, "30%");
  await wait(30);
  $("form").requestSubmit();
  await wait(80);
  assert.equal(scroll, "proof-1");
  assert.equal(uploads, 0);
  assert($("#proof-1 .hint").textContent.includes("第 2 张"));
  assert($("#proof-1 .hint").textContent.includes(name));
  assert($(".extraHelp details").textContent.includes("第二页"));
  await mark(w, 1);
  await wait(50);
  $("form").requestSubmit();
  await until(() => $(".reviewBox"));
  assert.equal(uploads, 0);
  assert.match($(".reviewTotal").textContent, /2 项活动证明，2 张图片/);
  $(".reviewActions button").click();
  await wait(40);
  assert(!$(".reviewBox"));
  assert.equal(uploads, 0);
  assert($("#proof-1 .photo div"));
  $("form").requestSubmit();
  await until(() => $(".reviewBox"));
  $(".reviewActions .primary").click();
  await until(() => w.localStorage.length > 0 && !$("button").disabled);
  assert.equal(uploads, 2);
  assert.equal($("code").textContent, code);
  const cached = w.localStorage.getItem("class-score:student:v2");
  assert(cached && ![name, id, code].some((v) => cached.includes(v)));
  w.close();
  let same = await page(cached);
  await until(() => same.$("input[type=file]"));
  assert(!same.$("[name=id]"));
  assert.equal(mineToken, cached);
  assert.equal(sent.remember, true);
  const expired = await page("expired");
  await until(() => expired.$("[name=code]"));
  assert(expired.$("[name=code]").required);
  assert.equal(expired.w.localStorage.length, 0);
  expired.w.close();
  const optout = await page();
  optout.$("input[type=checkbox]").click();
  await wait(50);
  await optout.login();
  assert.equal(lastLogin.remember, false);
  optout.w.close();
  same.$(".device button").click();
  await wait(80);
  assert.equal(same.w.localStorage.length, 0);
  assert(same.$("[name=id]"));
  assert(!same.$("input[type=file]"));
  same.w.close();
  let other = await page();
  other.w.document.querySelectorAll("nav button")[1].click();
  await wait(80);
  assert(other.$("[name=code]").required);
  other.w.close();
  const batch = async (tab, n) => {
    const input = tab.$("input[type=file]");
    Object.defineProperty(input, "files", {
      configurable: true,
      value: Array.from({ length: n }, () => new Blob([crypto.randomUUID()])),
    });
    input.dispatchEvent(new tab.w.Event("change", { bubbles: true }));
    await wait(120);
  };
  const dup = await page();
  await dup.login();
  const select = async (files) => {
    const node = dup.$("input[type=file]");
    Object.defineProperty(node, "files", { configurable: true, value: files });
    node.dispatchEvent(new dup.w.Event("change", { bubbles: true }));
    await wait(100);
  };
  const one = new Blob(["same"]);
  const boundary = {
    size: 30 * 1024 * 1024,
    arrayBuffer: async () => new Uint8Array([1]).buffer,
  };
  await select([
    one,
    new Blob(["same"]),
    boundary,
    { size: boundary.size + 1 },
  ]);
  assert.equal(dup.w.document.querySelectorAll(".proof").length, 2);
  assert.match(dup.$("output").textContent, /重复.*30 MB/);
  await select([one]);
  assert.match(dup.$("output").textContent, /重复/);
  assert.equal(dup.w.document.querySelectorAll(".proof").length, 2);
  dup.w.close();
  const many = await page();
  await many.login();
  await batch(many, 12);
  await batch(many, 39);
  assert(many.$("output").textContent.includes("还能添加 38 张"));
  await batch(many, 38);
  assert.equal(many.w.document.querySelectorAll(".proof").length, 50);
  assert.equal(many.$("input[type=file]"), null);
  for (let i = 0; i < 50; i++) {
    await mark(many.w, i);
    await wait(1);
  }
  many.$("form").requestSubmit();
  await until(() => many.$(".reviewBox"));
  assert.deepEqual(
    Array.from(many.w.document.querySelectorAll(".reviewCard dd"), (node) =>
      parseInt(node.textContent),
    ),
    [50, 0, 0],
  );
  many.$(".reviewActions .primary").click();
  await until(() => many.$("code"));
  assert.equal(uploads, 52);
  assert.equal(many.$("code").textContent, code);
  many.w.close();
  const partial = await page(cached, false, 49);
  await until(() => partial.$("input[type=file]"));
  await batch(partial, 2);
  assert(partial.$("output").textContent.includes("还能添加 1 张"));
  await batch(partial, 1);
  assert(partial.$("#proof-0 .hint").textContent.includes("第 50 张"));
  assert.equal(partial.$("input[type=file]"), null);
  partial.w.close();
  console.log("PASS: 12+38 images, reject 51, existing 49 + 1");
  const mixed = await page();
  await mixed.login();
  await batch(mixed, 3);
  assert(mixed.$(".addBar button").textContent.includes("添加新的活动证明"));
  mixed.$("#proof-1 .merge").click();
  await wait(50);
  assert.equal(mixed.w.document.querySelectorAll(".activity").length, 2);
  assert(!mixed.$(".activity select"));
  assert.equal(mixed.$(".activity").querySelectorAll(".proof").length, 2);
  mixed.$("#proof-1 button:last-child").click();
  await wait(50);
  assert.equal(mixed.w.document.querySelectorAll(".activity").length, 3);
  mixed.$("#proof-1 .types button:nth-child(2)").click();
  await wait(60);
  mixed.$(".addExtra").click();
  await batch(mixed, 2);
  assert.equal(mixed.$(".activity").querySelectorAll(".proof").length, 3);
  mixed.$("#proof-0 .types button:nth-child(2)").click();
  await wait(60);
  assert(mixed.$("output").textContent.includes("先移除"));
  assert.equal(
    mixed.$("#proof-0 .types button").getAttribute("aria-pressed"),
    "true",
  );
  for (const el of mixed.w.document.querySelectorAll(
    "#proof-1 .relation input",
  )) {
    Object.getOwnPropertyDescriptor(
      mixed.w.HTMLInputElement.prototype,
      "value",
    ).set.call(el, "模拟");
    el.dispatchEvent(new mixed.w.Event("input", { bubbles: true }));
    await wait(30);
  }
  for (const n of [0, 1, 2]) {
    await mark(mixed.w, n);
    await wait(40);
  }
  mixed.$("form").requestSubmit();
  await until(() => mixed.$(".reviewBox"));
  assert.deepEqual(
    Array.from(mixed.w.document.querySelectorAll(".reviewCard dd"), (node) =>
      parseInt(node.textContent),
    ),
    [2, 1, 2],
  );
  mixed.$(".reviewActions .primary").click();
  await until(() => mixed.$("code"));
  for (const n of [3, 4])
    assert.equal(sent.materials[sent.files[n]].parent, sent.files[0]);
  assert.equal(sent.materials[sent.files[1]].kind, "team");
  mixed.w.close();
  const old = await page(cached, false, 2);
  await until(() => old.$(".addExtra"));
  old.$(".addExtra").click();
  await batch(old, 1);
  old.$(".savedProof button").click();
  await wait(50);
  assert.equal(old.w.document.querySelectorAll(".savedProof").length, 2);
  old.$("form").requestSubmit();
  await until(() => old.$(".reviewBox"));
  assert.deepEqual(
    Array.from(old.w.document.querySelectorAll(".reviewCard dd"), (node) =>
      parseInt(node.textContent),
    ),
    [2, 0, 1],
  );
  old.$(".reviewActions .primary").click();
  await until(() => old.$("code"));
  assert.equal(sent.materials[sent.files[2]].parent, "old0");
  old.w.close();
  console.log(
    "PASS: grouped photos, merge/split, team, saved personal proof and multi-add",
  );
  let manager = await page(cached, true);
  assert(manager.$("[name=code]").required);
  assert(!manager.$(".device"));
  const box = manager.$("input[type=checkbox]");
  assert(!box.checked);
  box.click();
  await wait(50);
  manager.$("[name=id]").value = id;
  manager.$("[name=name]").value = name;
  manager.$("[name=code]").value = "mock-secret";
  manager.$("form").requestSubmit();
  await until(() => manager.$(".device"));
  assert(lastLogin.remember);
  const key = "class-score:admin:v1";
  const adminToken = manager.w.localStorage.getItem(key);
  assert.equal(adminToken, "manager-token");
  manager.w.close();
  const auto = await page(cached, true, 0, adminToken);
  await until(() => auto.$(".device"));
  assert(!auto.$("[name=code]"));
  auto.$("header button").click();
  await until(() => auto.$("[name=code]"));
  assert.equal(auto.w.localStorage.getItem(key), null);
  assert.equal(auto.w.localStorage.getItem("class-score:student:v2"), cached);
  auto.w.close();
  const invalid = await page(cached, true, 0, "expired");
  await until(() => invalid.$("[name=code]"));
  assert.equal(invalid.w.localStorage.getItem(key), null);
  invalid.w.close();
  console.log(
    "PASS admin opt-in, auto login, logout, expiry, student separation",
  );
  console.log(
    "PASS: missed image #2, scroll, block upload, save code, same browser, forget, new browser, admin isolation",
  );
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
