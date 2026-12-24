const fs = require("node:fs");
const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const { JSDOM } = require("jsdom");
async function check(path, mode) {
  let html = fs
    .readFileSync("docs/" + path + "index.html", "utf8")
    .replace(/\r\n/g, "\n");
  assert(!/<script[^>]+src=|<link[^>]+stylesheet/i.test(html));
  const scripts = Array.from(html.matchAll(/<script>([\s\S]*?)<\/script>/g));
  assert.equal(scripts.length, 2);
  for (const [, body] of scripts)
    assert(
      html.includes(
        "'sha256-" + createHash("sha256").update(body).digest("base64") + "'",
      ),
    );
  if (mode === "broken") html = html.replace(scripts[1][0], "");
  const { window: w } = new JSDOM(html, {
    url: "https://example.org/class-score/" + path + "?retry=1#test",
    runScripts: "dangerously",
    pretendToBeVisual: true,
    beforeParse(w) {
      const timeout = w.setTimeout.bind(w);
      w.setTimeout = (fn, n, ...args) =>
        timeout(fn, [12000, 15000].includes(n) ? 100 : n, ...args);
      if (mode === "session")
        w.localStorage.setItem("class-score:student:v2", "test");
      w.fetch = () =>
        mode === "ok"
          ? Promise.resolve(Response.json({ serverTime: Date.now() }))
          : new Promise(() => {});
    },
  });
  await new Promise((r) => setTimeout(r, 400));
  if (mode === "broken") assert(!w.document.querySelector("#recovery").hidden);
  else if (mode === "ok") assert(w.document.querySelector("input[name=id]"));
  else
    assert(w.document.querySelector("#root").textContent.includes("重新连接"));
  w.close();
}
Promise.all([
  check("", "ok"),
  check("admin/", "ok"),
  check("", "broken"),
  check("", "timeout"),
  check("", "session"),
])
  .then(() =>
    console.log(
      "PASS: single-file startup, hashes, missing bundle, info and session timeouts",
    ),
  )
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
