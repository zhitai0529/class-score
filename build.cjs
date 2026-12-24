const fs = require("node:fs");
const { createHash } = require("node:crypto");
const { buildSync } = require("esbuild");
const app = buildSync({
  entryPoints: ["src/portal.tsx"],
  bundle: true,
  minify: true,
  jsx: "automatic",
  target: "es2017",
  write: false,
}).outputFiles[0].text;
// Keep serving the old asset for cached copies of the previous HTML.
fs.writeFileSync("docs/app.js", app);
const css = fs.readFileSync("docs/style.css", "utf8").replace(/\r\n/g, "\n");
const guard = `(function(){
var retry=document.getElementById('retry');
retry.onclick=function(){location.replace(location.pathname+'?retry='+Date.now()+location.hash)};
function failed(){
 if(!document.getElementById('root').firstChild || document.getElementById('splash')){
 document.getElementById('root').hidden=true;
 document.getElementById('recovery').hidden=false;
 }
}
window.addEventListener('error',failed);
setTimeout(failed,15000);
})();`;
const hash = (s) =>
  "'sha256-" + createHash("sha256").update(s).digest("base64") + "'";
if (/<\/script/i.test(app)) throw Error("Unsafe script end tag");
for (const admin of [false, true]) {
  const title = admin ? "班长审核与统计" : "附加分证明提交";
  const html = `<!doctype html>
<html lang="zh-CN"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="referrer" content="no-referrer">
<meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src ${hash(guard)} ${hash(app)}; connect-src https://qzewsffiztsdpgqajwyy.supabase.co; img-src blob: 'self'; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; form-action 'none'">
<title>${title} · 班级手册</title>
<style>${css}</style></head>
<body>
<div id="root"><main id="splash"><article role="status"><h2>${title}</h2>正在加载页面…<p>若长时间没有打开，请切换网络后重新打开原链接。无需清除缓存。</p></article></main></div>
<div hidden id="recovery"><main><article role="alert"><h2>页面未能启动</h2><p>请切换 Wi-Fi 或移动网络后重试。如果仍无法打开，在微信右上角选择“在浏览器打开”。</p><button class="primary" id="retry">重新加载</button></article></main></div>
<script>${guard}</script>
<script>${app}</script>
</body></html>\n`;
  fs.writeFileSync(admin ? "docs/admin/index.html" : "docs/index.html", html);
}
