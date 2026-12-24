const { JSDOM } = require("jsdom"),
  assert = require("node:assert/strict"),
  fs = require("node:fs");
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const script = fs.readFileSync("docs/app.js", "utf8");
const name = "模拟学生",
  id = "00000000099",
  code = "a".repeat(32);
let lastLogin,
  scroll,
  uploads = 0;
async function page(saved, admin = false) {
  const { window: w } = new JSDOM('<div id="root"></div>', {
    pretendToBeVisual: true,
    runScripts: "outside-only",
    url:
      "https://example.org/class-score/" + (admin ? "admin/" : "") + "#example",
  });
  Object.defineProperty(w, "crypto", { value: crypto });
  Object.assign(w, {
    TextEncoder,
    TextDecoder,
    scrollTo() {},
    confirm: () => true,
  });
  w.HTMLElement.prototype.scrollIntoView = function () {
    scroll = this.id;
  };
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
  if (saved) w.localStorage.setItem("class-score:student:v1", saved);
  w.fetch = async (url, opts) => {
    const a = url.split("/").pop();
    const result = { serverTime: Date.now() };
    if (a === "student") {
      lastLogin = JSON.parse(opts.body);
      result.token = "ok";
    }
    if (a === "mine") result.row = { id, name, files: null };
    if (a === "upload") result.key = "img" + ++uploads;
    if (a === "send") result.editCode = code;
    return Response.json(result);
  };
  w.eval(script);
  await wait(100);
  const $ = (s) => w.document.querySelector(s);
  async function login() {
    $("[name=id]").value = id;
    $("[name=name]").value = name;
    $("form").requestSubmit();
    await wait(650);
  }
  return { w, $, login };
}
(async () => {
  let { w, $, login } = await page();
  await login();
  assert(lastLogin.first);
  let input = $("input[type=file]");
  Object.defineProperty(input, "files", {
    value: [{ size: 30 }, { size: 60 }],
  });
  input.dispatchEvent(new w.Event("change", { bubbles: true }));
  await wait(80);
  $("#proof-0 .photo").click();
  await wait(30);
  $("form").requestSubmit();
  await wait(80);
  assert.equal(scroll, "proof-1");
  assert.equal(uploads, 0);
  assert($("#proof-1 .hint").textContent.includes("第 2 张"));
  assert($("#proof-1 .hint").textContent.includes(name));
  $("#proof-1 .photo").click();
  await wait(50);
  $("form").requestSubmit();
  await wait(650);
  assert.equal(uploads, 2);
  assert.equal($("code").textContent, code);
  const cached = w.localStorage.getItem("class-score:student:v1");
  assert(cached && ![name, id, code].some((v) => cached.includes(v)));
  w.close();
  let same = await page(cached);
  assert(!same.$("[name=code]").required);
  await same.login();
  assert.equal(lastLogin.code, code);
  assert.equal(lastLogin.first, false);
  same.$(".device button").click();
  await wait(80);
  assert.equal(same.w.localStorage.length, 0);
  same.w.close();
  let other = await page();
  other.w.document.querySelectorAll("nav button")[1].click();
  await wait(80);
  assert(other.$("[name=code]").required);
  other.w.close();
  let manager = await page(cached, true);
  assert(manager.$("[name=code]").required);
  assert(!manager.$(".device"));
  manager.w.close();
  console.log(
    "PASS: missed image #2, scroll, block upload, save code, same browser, forget, new browser, admin isolation",
  );
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
