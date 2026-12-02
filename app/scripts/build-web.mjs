// ينسخ ملفات البوابة إلى مجلد www ليغلّفها التطبيق
import fs from "fs"; import path from "path";
const root = path.resolve("..");
const out = path.resolve("www");
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(path.join(out, "js", "vendor"), { recursive: true });
let html = fs.readFileSync(path.join(root, "portal.html"), "utf8");
html = html.replace('<a class="brand" href="index.html"', '<a class="brand" href="#/dashboard"');
fs.writeFileSync(path.join(out, "index.html"), html);
for (const f of ["config.js", "lock.js", "js/data.js", "js/app.js", "js/vendor/qrcode.min.js"]) fs.copyFileSync(path.join(root, f), path.join(out, f));
console.log("www ready");
