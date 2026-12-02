/* بيتومكس — بوابة المصنع */
(function () {
const BM = window.BM, S = BM.store;
const $ = s => document.querySelector(s);
const app = $("#app");
let me = null;

/* ---------- أدوات ---------- */
const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const num = (n, d = 2) => (Math.round((+n || 0) * 10 ** d) / 10 ** d).toLocaleString("en-US", { maximumFractionDigits: d });
const money = n => num(n) + " ر.س";
const co = () => S.get("settings", "company") || {};
const matrix = () => (S.get("settings", "perms") || {}).matrix || BM.DEFAULT_MATRIX;
const can = p => !!me && (matrix()[me.role] || []).includes(p);
const prod = id => S.get("catalog", id) || { name: "—", unit: "", cat: "" };
const cust = id => S.get("customers", id) || { name: "—" };
const proj = id => S.get("projects", id) || { name: "—" };
const user = id => S.get("users", id) || { name: "—" };
const veh = id => S.get("vehicles", id) || { code: "—" };
const plant = id => (co().plants || []).find(p => p.id === id) || { name: "—" };
const chip = s => { const v = BM.STATUS[s] || [s, "#636265"]; return `<span class="chip" style="--c:${v[1]}">${esc(v[0])}</span>`; };
const fmtDate = d => d ? new Date(d + (d.length === 10 ? "T00:00" : "")).toLocaleDateString("ar-SA-u-ca-gregory-nu-latn", { day: "numeric", month: "short", year: "numeric" }) : "—";
const wa = (phone, msg) => phone ? "https://wa.me/" + String(phone).replace(/\D/g, "") + "?text=" + encodeURIComponent(msg) : null;
const toast = (m, bad) => { const t = document.createElement("div"); t.className = "toast" + (bad ? " bad" : ""); t.textContent = m; document.body.appendChild(t); setTimeout(() => t.classList.add("in"), 10); setTimeout(() => { t.classList.remove("in"); setTimeout(() => t.remove(), 300); }, 2800); };
const nextNo = (t, prefix, start) => { const ns = S.list(t).map(x => parseInt(String(x.no || "").split("-").pop()) || 0); return prefix + "-" + (Math.max(start, ...ns) + 1); };
const pad2 = n => String(n).padStart(2, "0");
const nowTime = () => { const d = new Date(); return pad2(d.getHours()) + ":" + pad2(d.getMinutes()); };

function totals(o) {
  const sub = o.items.reduce((s, it) => s + (+it.qty || 0) * (+it.price || 0), 0);
  const vat = sub * (co().vatRate ?? 0.15);
  return { sub, vat, total: sub + vat, priced: o.items.every(it => it.price != null) };
}
const ordTickets = id => S.list("tickets").filter(t => t.orderId === id);
const deliveredQty = o => o.type === "concrete" ? ordTickets(o.id).filter(t => t.status === "done" || t.status === "returned").reduce((s, t) => s + (+t.qty || 0), 0) : null;
function custExposure(cid) {
  const inv = S.list("invoices").filter(i => i.customerId === cid).reduce((s, i) => s + (i.total - (i.paid || 0)), 0);
  const open = S.list("orders").filter(o => o.customerId === cid && ["accepted", "credit_ok", "scheduled", "preparing", "shipped", "in_progress", "delivered"].includes(o.status)).reduce((s, o) => s + totals(o).total, 0);
  return { inv, open, total: inv + open };
}
function visibleOrders() {
  let L = S.list("orders");
  if (can("orders.view_all")) return L;
  if (me.role === "customer") return L.filter(o => o.customerId === me.customerId);
  if (me.role === "driver") { const ids = new Set(S.list("tickets").filter(t => t.driverId === me.id).map(t => t.orderId)); return L.filter(o => ids.has(o.id)); }
  return L.filter(o => o.createdBy === me.id);
}
async function setStatus(o, status, note) {
  o.status = status; o.history = o.history || []; o.history.push({ status, by: me.id, note: note || "", at: BM.now() });
  await S.put("orders", o);
}
function mainProduct(o) { const it = o.items.find(i => prod(i.productId).cat === "concrete") || o.items[0]; return it ? prod(it.productId).name + " · " + num(it.qty, 1) + " " + prod(it.productId).unit : ""; }

/* ---------- التتبّع ووقت الوصول ---------- */
const RAD = Math.PI / 180, SPEED = 35, ROAD = 1.35, LOADMIN = 15;
const hav = (a, b) => { const dl = (b.lat - a.lat) * RAD, dg = (b.lng - a.lng) * RAD; const x = Math.sin(dl / 2) ** 2 + Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.sin(dg / 2) ** 2; return 12742 * Math.asin(Math.sqrt(x)); };
const hasLL = p => !!p && p.lat !== "" && p.lat != null && p.lng !== "" && p.lng != null && isFinite(+p.lat) && isFinite(+p.lng);
const LL = p => ({ lat: +p.lat, lng: +p.lng });
const hm = d => pad2(d.getHours()) + ":" + pad2(d.getMinutes());
const ACTIVE = ["loading", "departed", "arrived", "pouring"];
function truckPos(t) {
  if (t.pos && Date.now() - new Date(t.pos.at).getTime() < 30 * 60000) return Object.assign({ sim: false }, t.pos);
  if (S.mode !== "demo" || t.status !== "departed") return null;
  const o = S.get("orders", t.orderId), a = plant(o.plantId), b = proj(o.projectId);
  if (!hasLL(a) || !hasLL(b)) return null;
  const dep = t.ts && t.ts.departed ? new Date(t.ts.departed).getTime() : Date.now() - 5 * 60000;
  const dur = hav(LL(a), LL(b)) * ROAD / SPEED * 3600000;
  const k = Math.min(0.96, Math.max(0.02, (Date.now() - dep) / dur));
  return { lat: +a.lat + (b.lat - a.lat) * k + Math.sin(k * Math.PI) * 0.006, lng: +a.lng + (b.lng - a.lng) * k, at: new Date().toISOString(), sim: true };
}
function etaInfo(t) {
  const o = S.get("orders", t.orderId); if (!o) return null;
  const site = proj(o.projectId), pl = plant(o.plantId);
  if (!hasLL(site)) return t.status === "departed" ? { txt: "حدّد موقع المشروع على الخريطة لحساب وقت الوصول" } : null;
  if (t.status === "departed") {
    const p = truckPos(t); if (!p) return { txt: "بانتظار موقع الشاحنة من جوال السائق" };
    const km = hav(LL(p), LL(site)) * ROAD, min = Math.max(1, Math.round(km / SPEED * 60));
    return { km, min, at: new Date(Date.now() + min * 60000), p };
  }
  if (t.status === "loading" && hasLL(pl)) { const km = hav(LL(pl), LL(site)) * ROAD, min = Math.round(km / SPEED * 60) + LOADMIN; return { km, min, at: new Date(Date.now() + min * 60000) }; }
  if (t.status === "arrived" || t.status === "pouring") return { txt: "الشاحنة في الموقع" };
  return null;
}
const etaTxt = e => !e ? "" : e.txt ? e.txt : `الوصول المتوقع ${hm(e.at)} · بعد ${e.min} دقيقة · ${num(e.km, 1)} كم`;
const tkLabel = t => { const o = S.get("orders", t.orderId); return ((BM.TICKET[o.type] || []).find(x => x[0] === t.status) || [0, t.status])[1]; };
function activeTickets(orderIds) { return S.list("tickets").filter(t => ACTIVE.includes(t.status) && (!orderIds || orderIds.includes(t.orderId))); }

/* الخرائط */
let MAPS = [];
const mkIcon = (k, label) => window.L.divIcon({ className: "", html: `<div class="mk mk-${k}">${label || ""}</div>`, iconSize: null });
function mapItems(key) {
  let orders = key === "live" ? S.list("orders").filter(o => activeTickets([o.id]).length) : key === "exec" ? S.list("orders").filter(o => o.date === BM.today() && ["scheduled", "in_progress", "shipped", "preparing", "delivered"].includes(o.status)) : [S.get("orders", key.split(":")[1])];
  orders = orders.filter(o => o && visibleOrders().some(x => x.id === o.id));
  const sites = [], plants = [], trucks = [], seenP = new Set(), seenS = new Set();
  if (key === "exec") (co().plants || []).filter(hasLL).forEach(pl => { seenP.add(pl.id); plants.push({ ...LL(pl), name: pl.name }); });
  orders.forEach(o => {
    const p = proj(o.projectId), pl = plant(o.plantId);
    if (hasLL(p) && !seenS.has(p.id)) { seenS.add(p.id); sites.push({ ...LL(p), name: p.name }); }
    if (hasLL(pl) && !seenP.has(pl.id)) { seenP.add(pl.id); plants.push({ ...LL(pl), name: pl.name }); }
    ordTickets(o.id).filter(t => t.status === "departed" || (t.pos && ACTIVE.includes(t.status))).forEach(t => { const q = truckPos(t); if (q) trucks.push({ ...LL(q), t, sim: q.sim }); });
  });
  return { sites, plants, trucks };
}
function drawMap(m) {
  const L = window.L; m.layer.clearLayers(); const pts = [], it = mapItems(m.key);
  it.plants.forEach(p => { L.marker([p.lat, p.lng], { icon: mkIcon("plant", "مصنع") }).bindTooltip(esc(p.name)).addTo(m.layer); pts.push([p.lat, p.lng]); });
  it.sites.forEach(p => { L.marker([p.lat, p.lng], { icon: mkIcon("site", "الموقع") }).bindTooltip(esc(p.name)).addTo(m.layer); pts.push([p.lat, p.lng]); });
  it.trucks.forEach(x => {
    if (x.t.track && x.t.track.length > 1) L.polyline(x.t.track, { color: "#FD7B00", weight: 4, opacity: .6 }).addTo(m.layer);
    const dly = delayOf(x.t);
    L.marker([x.lat, x.lng], { icon: mkIcon(dly ? "truck late" : "truck", esc(veh(x.t.vehicleId).code) + (dly ? " +" + dly.min + "د" : "")), zIndexOffset: dly ? 1200 : 1000 }).bindTooltip(esc(etaTxt(etaInfo(x.t)) + (x.sim ? " (محاكاة تجريبية)" : ""))).addTo(m.layer);
    pts.push([x.lat, x.lng]);
  });
  if (!m.fitted) { if (pts.length) m.map.fitBounds(pts, { padding: [50, 50], maxZoom: 15 }); else m.map.setView([24.4672, 39.6111], 11); m.fitted = true; }
}
function mountMaps() {
  MAPS.forEach(m => m.map.remove()); MAPS = [];
  const els = document.querySelectorAll("[data-map]"); if (!els.length) return;
  if (!window.L) { els.forEach(el => el.innerHTML = '<p class="empty">تعذر تحميل الخريطة. تحقق من الاتصال بالإنترنت.</p>'); return; }
  els.forEach(el => {
    const map = window.L.map(el, { scrollWheelZoom: el.dataset.map === "exec" });
    window.L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "© OpenStreetMap" }).addTo(map);
    const m = { el, map, key: el.dataset.map, layer: window.L.layerGroup().addTo(map), fitted: false }; MAPS.push(m); drawMap(m);
  });
}
function trackRows(ids) {
  const T = activeTickets(ids).concat(S.list("tickets").filter(t => t.status === "assigned" && ids.includes(t.orderId)));
  if (!T.length) return `<p class="empty">لا توجد شاحنات في الطريق الآن.</p>`;
  return `<ul class="rows">${T.map(t => `<li><span><b>${esc(veh(t.vehicleId).code)}</b> · ${esc(t.no)} · ${num(t.qty, 1)}<small data-eta="${t.id}">${esc(etaTxt(etaInfo(t)))}</small></span><span class="chip" style="--c:${t.status === "assigned" ? "#8E8E93" : "#B85400"}">${esc(tkLabel(t))}</span></li>`).join("")}</ul>`;
}
async function tickTracking() {
  if (!me || document.querySelector(".modal")) return;
  if (!MAPS.length && !document.querySelector("[data-eta]")) return;
  if (S.mode === "supabase") { try { await S.refresh("tickets"); } catch (e) {} }
  MAPS.forEach(drawMap);
  document.querySelectorAll("[data-eta]").forEach(el => { const t = S.get("tickets", el.dataset.eta); el.textContent = t ? etaTxt(etaInfo(t)) : ""; });
}
setInterval(tickTracking, 10000);

/* مشاركة موقع السائق */
let WATCH = null, WATCH_T = null, lastSent = 0, flushT = null, BGW = null;
const NATIVE = !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
const BGeo = NATIVE && window.Capacitor.registerPlugin ? window.Capacitor.registerPlugin("BackgroundGeolocation") : null;
function onFix(lat, lng, spdMs, acc) {
  const tk = S.get("tickets", WATCH_T); if (!tk) return stopShare();
  tk.pos = { lat, lng, at: new Date().toISOString(), spd: spdMs != null ? Math.round(spdMs * 3.6) : null, acc: Math.round(acc || 0) };
  const o = S.get("orders", tk.orderId), site = proj(o.projectId);
  const arrive = tk.status === "departed" && hasLL(site) && hav(LL(tk.pos), LL(site)) < 0.2;
  const wait = 15000 - (Date.now() - lastSent);
  clearTimeout(flushT);
  if (arrive || wait <= 0) flushPos(arrive); else flushT = setTimeout(() => flushPos(false), wait);
}
async function flushPos(arrive) {
  const tk = S.get("tickets", WATCH_T); if (!tk || !tk.pos) return;
  lastSent = Date.now();
  tk.track = (tk.track || []).concat([[+tk.pos.lat.toFixed(5), +tk.pos.lng.toFixed(5)]]).slice(-300);
  if (arrive) { tk.status = "arrived"; tk.times = tk.times || {}; tk.times.arrived = nowTime(); tk.ts = tk.ts || {}; tk.ts.arrived = new Date().toISOString(); }
  try { await S.put("tickets", tk); } catch (e) {}
  const el = document.querySelector(`[data-share="${tk.id}"]`); if (el) el.textContent = "آخر تحديث للموقع " + hm(new Date());
  if (arrive) { stopShare(); toast("وصلت الموقع — تم التسجيل تلقائيًا"); render(); }
}
function stopShare() { clearTimeout(flushT); if (BGW != null && BGeo) { BGeo.removeWatcher({ id: BGW }).catch(() => {}); BGW = null; } if (WATCH != null && navigator.geolocation) navigator.geolocation.clearWatch(WATCH); WATCH = null; WATCH_T = null; }
function startShare(t) {
  stopShare(); WATCH_T = t.id; lastSent = 0;
  if (BGeo) {
    BGeo.addWatcher({ backgroundTitle: "بيتومكس — توصيل " + t.no, backgroundMessage: "يتم مشاركة موقع الشاحنة حتى الوصول للموقع", requestPermissions: true, stale: false, distanceFilter: 25 },
      (loc, err) => {
        if (err) { if (err.code === "NOT_AUTHORIZED") { toast("فعّل صلاحية الموقع للتطبيق من الإعدادات", true); BGeo.openSettings().catch(() => {}); } stopShare(); render(); return; }
        if (loc) onFix(loc.latitude, loc.longitude, loc.speed, loc.accuracy);
      }).then(id => { BGW = id; }).catch(() => { toast("تعذر تشغيل التتبّع", true); stopShare(); });
    return;
  }
  if (!navigator.geolocation) { WATCH_T = null; return toast("الجهاز لا يدعم تحديد الموقع", true); }
  WATCH = navigator.geolocation.watchPosition(p => {
    onFix(p.coords.latitude, p.coords.longitude, p.coords.speed, p.coords.accuracy);
  }, err => { if (err.code === 1) { toast("اسمح للمتصفح بالوصول لموقعك لتفعيل التتبّع", true); stopShare(); render(); } else { const el = document.querySelector(`[data-share="${WATCH_T}"]`); if (el) el.textContent = "إشارة GPS ضعيفة — نحاول مجددًا"; } },
  { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 });
}

/* ---------- أيقونات ---------- */
const I = {
  home: '<path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  cal: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  truck: '<path d="M2 16V7h12v9M14 10h4l4 4v2"/><circle cx="6.5" cy="17.5" r="2"/><circle cx="17.5" cy="17.5" r="2"/>',
  flask: '<path d="M9 3h6M10 3v6L4.5 19a1.5 1.5 0 0 0 1.3 2.2h12.4a1.5 1.5 0 0 0 1.3-2.2L14 9V3"/><path d="M7 15h10"/>',
  wallet: '<rect x="3" y="6" width="18" height="14" rx="2"/><path d="M3 10h18M16 15h2"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.5 3.4-5.5 6.5-5.5s5.7 2 6.5 5.5M16 4.5a3.5 3.5 0 0 1 0 7M18.5 14.5c1.6.8 2.7 2.6 3 5.5"/>',
  box: '<path d="M3 7l9-4 9 4-9 4-9-4zM3 7v10l9 4 9-4V7M12 11v10"/>',
  chart: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  shield: '<path d="M12 3l8 3v6c0 5-4 8-8 9-4-1-8-4-8-9V6z"/>',
  wheel: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="2.5"/><path d="M12 3v6.5M4.5 16l5.3-3M19.5 16l-5.3-3"/>',
  out: '<path d="M15 4h4a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-4M10 16l-4-4 4-4M6 12h10"/>',
  wa: '<path d="M3 21l1.6-4.7A8.5 8.5 0 1 1 8 19.7z"/>',
  phone: '<path d="M5 3h4l2 5-3 2a12 12 0 0 0 6 6l2-3 5 2v4a2 2 0 0 1-2 2A18 18 0 0 1 3 5a2 2 0 0 1 2-2z"/>',
  pin: '<path d="M12 21s7-6 7-12a7 7 0 0 0-14 0c0 6 7 12 7 12z"/><circle cx="12" cy="9" r="2.5"/>',
  print: '<path d="M6 9V3h12v6M6 18H4a1 1 0 0 1-1-1v-6a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v6a1 1 0 0 1-1 1h-2M6 14h12v7H6z"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  wrench: '<path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.6 2.6-2.4-.6-.6-2.4z"/>',
  down: '<path d="M12 4v12M6 10l6 6 6-6M4 20h16"/>',
  doc: '<path d="M6 3h9l4 4v14H6zM14 3v5h5M9 13h7M9 17h7"/>',
  bell: '<path d="M6 16V11a6 6 0 1 1 12 0v5l2 2H4zM10 20a2 2 0 0 0 4 0"/>'
};
const ic = (n, s = 20) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${I[n]}</svg>`;

/* ---------- التنقل ---------- */
function navItems() {
  if (!me) return [];
  if (me.role === "customer") return [["dashboard", "الرئيسية", "home"], ["orders", "طلباتي", "list"], ["new", "طلب جديد", "plus"], ["projects", "مشاريعي", "pin"], ["invoices", "فواتيري", "wallet"]];
  if (me.role === "driver") return [["driver", "حمولاتي", "wheel"]];
  const N = [["exec", "الواجهة التنفيذية", "chart", "exec.view"], ["dashboard", "لوحة التحكم", "home", "dashboard"], ["orders", "الطلبات", "list", "orders.view_all"], ["new", "طلب جديد", "plus", "orders.create"],
    ["dispatch", "الجدولة والتوزيع", "cal", "orders.schedule"], ["dispatch", "الجدولة والتوزيع", "cal", "store.prepare"], ["qc", "الجودة والمختبر", "flask", "qc.record"],
    ["finance", "المالية", "wallet", "invoices.manage"], ["finance", "المالية", "wallet", "orders.approve_credit"], ["customers", "العملاء والمشاريع", "users", "customers.manage"],
    ["catalog", "المنتجات والمخزون", "box", "catalog.manage"], ["fleet", "الأسطول والصيانة", "truck", "fleet.manage"], ["reports", "التقارير", "chart", "reports.view"],
    ["users", "المستخدمين والصلاحيات", "shield", "users.manage"], ["audit", "سجل التدقيق", "doc", "audit.view"], ["settings", "الإعدادات", "gear", "settings.manage"], ["driver", "حمولاتي", "wheel", "tickets.drive"]];
  const seen = new Set();
  return N.filter(n => can(n[3]) && !seen.has(n[0]) && seen.add(n[0]));
}
function shell(active, title, body, actions) {
  const nav = navItems().map(n => `<a href="#/${n[0]}" class="${n[0] === active ? "on" : ""}">${ic(n[2])}<span>${n[1]}</span></a>`).join("");
  return `<div class="shell">
  <aside class="side" id="side">
    <a class="brand" href="index.html" title="الموقع العام"><svg width="110" height="35" viewBox="0 0 1128 362" role="img" aria-label="بيتومكس"><use href="#bm-logo" width="1128" height="551"/></svg></a>
    <nav>${nav}</nav>
    <div class="who"><b>${esc(me.name)}</b><span>${esc(BM.ROLES[me.role])}${S.mode === "demo" ? " · تجريبي" : ""}</span><button class="ghost" data-act="logout">${ic("out", 18)}خروج</button></div>
  </aside>
  <div class="main">
    <header class="top"><button class="ghost only-m" data-act="menu" aria-label="القائمة">${ic("menu")}</button><h1>${esc(title)}</h1><b class="demo-b">نموذج</b><div class="acts">${actions || ""}</div></header>
    <div class="content">${body}</div>
  </div></div>`;
}

/* ---------- نافذة منبثقة ---------- */
function modal(title, inner, onSubmit, submitLabel) {
  const m = document.createElement("div"); m.className = "modal";
  m.innerHTML = `<form class="mbox" novalidate><div class="mhead"><h2>${esc(title)}</h2><button type="button" class="x" aria-label="إغلاق">×</button></div><div class="mbody">${inner}</div>${onSubmit ? `<div class="mfoot"><button type="button" class="btn ghost x">إلغاء</button><button class="btn pri">${esc(submitLabel || "حفظ")}</button></div>` : ""}</form>`;
  document.body.appendChild(m);
  const f = m.querySelector("form");
  const close = () => m.remove();
  m.querySelectorAll(".x").forEach(b => b.onclick = close);
  m.addEventListener("click", e => { if (e.target === m) close(); });
  f.onsubmit = async e => {
    e.preventDefault(); if (!onSubmit) return;
    const fd = Object.fromEntries(new FormData(f).entries());
    f.querySelectorAll("input[type=checkbox]").forEach(c => { if (c.name && !c.name.includes(":")) fd[c.name] = c.checked; });
    try { const r = await onSubmit(fd, f); if (r !== false) { close(); render(); } } catch (err) { toast(err.message || "حدث خطأ", true); }
  };
  setTimeout(() => { const i = f.querySelector("input,select,textarea"); i && i.focus(); }, 30);
  return m;
}
const field = (label, html, cls) => `<label class="fld ${cls || ""}"><span>${label}</span>${html}</label>`;
const inp = (name, val, type, extra) => `<input name="${name}" type="${type || "text"}" value="${esc(val ?? "")}" ${extra || ""}>`;
const sel = (name, opts, val, extra) => `<select name="${name}" ${extra || ""}>${opts.map(o => `<option value="${esc(o[0])}" ${String(o[0]) === String(val ?? "") ? "selected" : ""}>${esc(o[1])}</option>`).join("")}</select>`;

/* ---------- الدخول ---------- */
function loginView() {
  if (S.mode === "demo") {
    const groups = {};
    S.list("users").filter(u => u.active).forEach(u => (groups[u.role] = groups[u.role] || []).push(u));
    return `<div class="login"><div class="lcard">
      <svg width="170" height="55" viewBox="0 0 1128 362" role="img" aria-label="بيتومكس"><use href="#bm-logo" width="1128" height="551"/></svg>
      <b class="demo-b">نموذج</b><h1>بوابة مصانع بيتومكس</h1><p class="mut">نسخة تجريبية: البيانات تُحفظ في متصفحك فقط. اختر حسابًا لتجربة النظام بصلاحياته.</p>
      <div class="roles">${Object.keys(BM.ROLES).filter(r => groups[r]).map(r => `<div class="rg"><h3>${esc(BM.ROLES[r])}</h3>${groups[r].map(u => `<button class="ru" data-act="demo-login" data-id="${u.id}">${esc(u.name)}</button>`).join("")}</div>`).join("")}</div>
      <p class="mut sm"><a href="index.html">العودة للموقع</a> · <button class="link" data-act="reset-demo">إعادة البيانات التجريبية</button></p>
    </div></div>`;
  }
  return `<div class="login"><div class="lcard narrow">
    <svg width="170" height="55" viewBox="0 0 1128 362" role="img" aria-label="بيتومكس"><use href="#bm-logo" width="1128" height="551"/></svg>
    <b class="demo-b">نموذج</b><h1>بوابة مصانع بيتومكس</h1>
    <div class="tabs"><button class="on" data-act="tab-login">دخول</button><button data-act="tab-signup">حساب عميل جديد</button></div>
    <form id="lf" class="stack">${field("البريد الإلكتروني", inp("email", "", "email", 'autocomplete="email" required'))}${field("كلمة المرور", inp("password", "", "password", 'autocomplete="current-password" required'))}<div id="su" hidden>${field("الاسم أو اسم المنشأة", inp("name", ""))}${field("الجوال", inp("phone", "", "tel"))}</div><button class="btn pri wide">دخول</button><p class="err" id="lerr"></p></form>
    <p class="mut sm"><a href="index.html">العودة للموقع</a></p></div></div>`;
}

/* ---------- لوحة التحكم ---------- */
function myActions() {
  const L = visibleOrders(), A = [];
  L.forEach(o => {
    const s = o.status;
    if (s === "new" && can("orders.quote")) A.push([o, "إصدار عرض سعر"]);
    else if (s === "quoted" && (me.role === "customer")) A.push([o, "راجع العرض واعتمده"]);
    else if ((s === "accepted" || s === "credit_hold") && can("orders.approve_credit")) A.push([o, s === "credit_hold" ? "موقوف — يحتاج قرار" : "اعتماد مالي"]);
    else if (s === "credit_ok" && o.type === "concrete" && can("orders.schedule")) A.push([o, "جدولة الصبّة"]);
    else if (s === "credit_ok" && o.type === "products" && can("store.prepare")) A.push([o, "بدء التجهيز"]);
    else if (s === "preparing" && can("store.prepare")) A.push([o, "شحن الطلب"]);
    else if (s === "delivered" && can("invoices.manage")) A.push([o, "إصدار الفاتورة"]);
  });
  return A;
}
function dashboardView() {
  const L = visibleOrders(), td = BM.today();
  const todays = L.filter(o => o.date === td && ["scheduled", "in_progress", "preparing", "shipped"].includes(o.status));
  const tk = S.list("tickets").filter(t => L.some(o => o.id === t.orderId));
  const onRoad = tk.filter(t => ["loading", "departed", "arrived", "pouring"].includes(t.status)).length;
  const volToday = tk.filter(t => (t.status === "done" || t.status === "returned") && (S.get("orders", t.orderId) || {}).date === td).reduce((s, t) => s + (+t.qty || 0), 0);
  const invs = S.list("invoices").filter(i => me.role !== "customer" || i.customerId === me.customerId);
  const due = invs.reduce((s, i) => s + (i.total - (i.paid || 0)), 0);
  const A = myActions();
  let kpis = me.role === "customer"
    ? [["طلبات نشطة", L.filter(o => !["paid", "cancelled", "rejected"].includes(o.status)).length], ["عروض بانتظارك", L.filter(o => o.status === "quoted").length], ["صبّات اليوم", todays.length], ["المستحق عليك", money(due)]]
    : [["صبّات وتجهيزات اليوم", todays.length], ["حمولات في الطريق", onRoad], ["م³ مسلّمة اليوم", num(volToday, 1)], ["بانتظار إجراء", A.length]];
  if (can("invoices.manage")) kpis[3] = ["مستحقات العملاء", money(due)];
  const steps = o => { const f = BM.FLOW[o.type], i = f.indexOf(o.status); return `<div class="mini">${f.map((s, k) => `<i class="${k <= i ? "on" : ""}" title="${esc(BM.STATUS[s][0])}"></i>`).join("")}</div>`; };
  const body = `
  <div class="kpis">${kpis.map(k => `<div class="kpi"><span>${k[0]}</span><b>${typeof k[1] === "number" ? num(k[1], 0) : k[1]}</b></div>`).join("")}</div>
  ${(() => { const ids = L.map(o => o.id), T = S.list("tickets").filter(t => ids.includes(t.orderId) && ["loading", "departed", "arrived"].includes(t.status)); return T.length ? `<section class="card onway"><h2>${me.role === "customer" ? "في الطريق إليك" : "شاحنات في الطريق"}</h2><ul class="rows">${T.map(t => { const o = S.get("orders", t.orderId); return `<li><a href="#/order/${o.id}"><b>${esc(veh(t.vehicleId).code)} · ${esc(proj(o.projectId).name)}</b><small data-eta="${t.id}">${esc(etaTxt(etaInfo(t)))}</small></a><span class="chip" style="--c:#B85400">${esc(tkLabel(t))}</span></li>`; }).join("")}</ul></section>` : ""; })()}
  ${me.role !== "customer" ? (() => { const AL = staffAlerts(); return AL.length ? `<section class="card alerts"><h2>${ic("bell", 18)} تنبيهات (${AL.length})</h2><ul class="rows">${AL.slice(0, 8).map(a => `<li><a href="${a[2]}"><b>${esc(a[1])}</b></a><i class="dot ${a[0]}"></i></li>`).join("")}</ul></section>` : ""; })() : (() => { const U = updatesFeed(L, 5); return U.length ? `<section class="card"><h2>${ic("bell", 18)} آخر التحديثات</h2><ul class="rows">${U.map(([o, h]) => `<li><a href="#/order/${o.id}"><b>${esc(o.no)} · ${esc(proj(o.projectId).name)}</b><small>${new Date(h.at).toLocaleString("ar-SA-u-ca-gregory-nu-latn", { dateStyle: "medium", timeStyle: "short" })}${h.note ? " · " + esc(h.note) : ""}</small></a>${chip(h.status)}</li>`).join("")}</ul></section>` : ""; })()}
  <div class="grid2">
    <section class="card"><h2>يحتاج إجراء منك</h2>${A.length ? `<ul class="rows">${A.slice(0, 8).map(([o, a]) => `<li><a href="#/order/${o.id}"><b>${esc(o.no)}</b> · ${esc(cust(o.customerId).name)}<small>${esc(mainProduct(o))}</small></a><span class="tag">${esc(a)}</span></li>`).join("")}</ul>` : `<p class="empty">لا يوجد شيء ينتظرك الآن.</p>`}</section>
    <section class="card"><h2>جدول اليوم</h2>${todays.length ? `<ul class="rows">${todays.sort((a, b) => a.time.localeCompare(b.time)).map(o => `<li><a href="#/order/${o.id}"><b>${esc(o.time)}</b> · ${esc(proj(o.projectId).name)}<small>${esc(mainProduct(o))}</small></a>${chip(o.status)}</li>`).join("")}</ul>` : `<p class="empty">لا توجد صبّات مجدولة اليوم.</p>`}</section>
  </div>
  <section class="card"><h2>${me.role === "customer" ? "طلباتي النشطة" : "أحدث الطلبات"}</h2>
    <ul class="rows">${L.filter(o => !["cancelled", "rejected"].includes(o.status)).slice(-6).reverse().map(o => `<li><a href="#/order/${o.id}"><b>${esc(o.no)}</b> · ${esc(me.role === "customer" ? proj(o.projectId).name : cust(o.customerId).name)}<small>${esc(mainProduct(o))} · ${fmtDate(o.date)}</small></a><div class="end">${steps(o)}${chip(o.status)}</div></li>`).join("") || `<li class="empty">لا توجد طلبات بعد.</li>`}</ul>
  </section>`;
  return shell("dashboard", me.role === "customer" ? "أهلًا " + me.name : "لوحة التحكم", body, can("orders.create") ? `<a class="btn pri" href="#/new">${ic("plus", 18)}طلب جديد</a>` : "");
}

/* ---------- قائمة الطلبات ---------- */
let F = { q: "", st: "", type: "" };
function ordersView() {
  let L = visibleOrders().slice().reverse();
  if (F.st) L = L.filter(o => o.status === F.st);
  if (F.type) L = L.filter(o => o.type === F.type);
  if (F.q) { const q = F.q.toLowerCase(); L = L.filter(o => [o.no, cust(o.customerId).name, proj(o.projectId).name, o.element].join(" ").toLowerCase().includes(q)); }
  const body = `<div class="filters">
    <input type="search" placeholder="بحث برقم الطلب أو العميل أو المشروع" value="${esc(F.q)}" data-f="q">
    ${sel("st", [["", "كل الحالات"], ...Object.entries(BM.STATUS).map(([k, v]) => [k, v[0]])], F.st, 'data-f="st"')}
    ${sel("type", [["", "كل الأنواع"], ["concrete", "خرسانة"], ["products", "منتجات أسمنتية"]], F.type, 'data-f="type"')}
  </div>
  <div class="card flush"><div class="scroll"><table class="tbl"><thead><tr><th>الطلب</th>${me.role !== "customer" ? "<th>العميل</th>" : ""}<th>المشروع</th><th>المنتج</th><th>التاريخ</th><th class="n">الإجمالي</th><th>الحالة</th></tr></thead>
  <tbody>${L.map(o => { const t = totals(o); return `<tr data-href="#/order/${o.id}"><td><a href="#/order/${o.id}"><b>${esc(o.no)}</b></a><small>${o.type === "concrete" ? "خرسانة" : "منتجات"}</small></td>${me.role !== "customer" ? `<td>${esc(cust(o.customerId).name)}</td>` : ""}<td>${esc(proj(o.projectId).name)}</td><td>${esc(mainProduct(o))}</td><td class="nw">${fmtDate(o.date)} ${esc(o.time || "")}</td><td class="n">${t.priced ? money(t.total) : "—"}</td><td>${chip(o.status)}</td></tr>`; }).join("") || `<tr><td colspan="7" class="empty">لا توجد طلبات مطابقة.</td></tr>`}</tbody></table></div></div>`;
  return shell("orders", me.role === "customer" ? "طلباتي" : "الطلبات", body, can("orders.create") ? `<a class="btn pri" href="#/new">${ic("plus", 18)}طلب جديد</a>` : "");
}

/* ---------- طلب جديد ---------- */
let NO = null;
function newView() {
  const isC = me.role === "customer";
  NO = NO || { type: "concrete", customerId: isC ? me.customerId : "", projectId: "", grade: "c30", qty: "", element: "", slump: "120", pump: true, date: BM.today(1), time: "07:00", plantId: (co().plants || [{}])[0].id, notes: "", lines: [{ productId: "blk20", qty: "" }] };
  const custs = S.list("customers").filter(c => c.active);
  const projs = S.list("projects").filter(p => p.customerId === NO.customerId);
  const grades = S.list("catalog").filter(p => p.cat === "concrete" && p.active);
  const others = S.list("catalog").filter(p => p.cat !== "concrete" && p.cat !== "service" && p.active);
  const est = estimate();
  const body = `<form id="nof" class="card form" novalidate>
    <div class="seg" role="radiogroup" aria-label="نوع الطلب"><button type="button" data-act="no-type" data-v="concrete" class="${NO.type === "concrete" ? "on" : ""}">خرسانة جاهزة</button><button type="button" data-act="no-type" data-v="products" class="${NO.type === "products" ? "on" : ""}">منتجات أسمنتية (بلوك، انترلوك، رمل…)</button></div>
    <div class="g2">
      ${isC ? "" : field("العميل", sel("customerId", [["", "اختر العميل"], ...custs.map(c => [c.id, c.name])], NO.customerId, 'data-no required'))}
      ${field("المشروع / الموقع", `<div class="row">${sel("projectId", [["", projs.length ? "اختر المشروع" : "لا توجد مشاريع"], ...projs.map(p => [p.id, p.name])], NO.projectId, "data-no required")}<button type="button" class="btn ghost" data-act="add-project" ${NO.customerId ? "" : "disabled"}>+ مشروع</button></div>`)}
    </div>
    ${NO.type === "concrete" ? `<div class="g3">
      ${field("الدرجة", sel("grade", grades.map(g => [g.id, g.name]), NO.grade, "data-no"))}
      ${field("الكمية (م³)", inp("qty", NO.qty, "number", 'min="1" step="0.5" inputmode="decimal" data-no required'))}
      ${field("العنصر", inp("element", NO.element, "text", 'placeholder="سقف، قواعد، أعمدة…" data-no'))}
      ${field("الهبوط المطلوب (مم)", inp("slump", NO.slump, "number", "data-no"))}
      ${field("تاريخ الصبّة", inp("date", NO.date, "date", "data-no required"))}
      ${field("وقت البدء", inp("time", NO.time, "time", "data-no"))}
    </div><label class="chk"><input type="checkbox" name="pump" data-no ${NO.pump ? "checked" : ""}> أحتاج مضخة</label>`
    : `<div class="lines">${NO.lines.map((l, i) => `<div class="line">${sel("p:" + i, others.map(p => [p.id, p.name + " (" + p.unit + ")"]), l.productId, `data-line="${i}" data-k="productId"`)}${inp("q:" + i, l.qty, "number", `min="1" placeholder="الكمية" data-line="${i}" data-k="qty"`)}<button type="button" class="btn ghost" data-act="rm-line" data-i="${i}" aria-label="حذف">×</button></div>`).join("")}<button type="button" class="btn ghost" data-act="add-line">+ إضافة منتج</button></div>
    <div class="g2">${field("تاريخ التسليم", inp("date", NO.date, "date", "data-no"))}${field("الوقت المفضل", inp("time", NO.time, "time", "data-no"))}</div>`}
    ${isC ? "" : field("المصنع / المحطة", sel("plantId", (co().plants || []).map(p => [p.id, p.name]), NO.plantId, "data-no"))}
    ${field("ملاحظات", `<textarea name="notes" data-no rows="3">${esc(NO.notes)}</textarea>`)}
    <div class="est"><span>${isC ? "السعر التقديري (السعر النهائي في عرض السعر)" : "القيمة حسب قائمة الأسعار"}</span><b>${est ? money(est) : "—"}</b><small>شامل الضريبة ${Math.round((co().vatRate ?? .15) * 100)}٪</small></div>
    <div class="acts end">${can("orders.quote") ? `<label class="chk"><input type="checkbox" id="directQuote" checked> إصدار عرض السعر مباشرة بأسعار القائمة</label>` : ""}<button class="btn pri">${isC ? "إرسال الطلب" : "إنشاء الطلب"}</button></div>
  </form>`;
  return shell("new", "طلب جديد", body);
}
function buildItems() {
  if (NO.type === "concrete") { const it = [{ productId: NO.grade, qty: +NO.qty || 0 }]; if (NO.pump) it.push({ productId: "pump", qty: 1 }); return it; }
  return NO.lines.filter(l => +l.qty > 0).map(l => ({ productId: l.productId, qty: +l.qty }));
}
function estimate() { const it = buildItems(); const s = it.reduce((a, i) => a + i.qty * (+prod(i.productId).price || 0), 0); return s ? s * (1 + (co().vatRate ?? .15)) : 0; }
async function submitNew(direct) {
  const items = buildItems();
  if (!NO.customerId) return toast("اختر العميل", true);
  if (!NO.projectId) return toast("اختر المشروع أو أضف مشروعًا", true);
  if (!items.length || !items[0].qty) return toast("أدخل الكمية", true);
  const o = { id: BM.uid("o"), no: nextNo("orders", "BM", 1000), type: NO.type, customerId: NO.customerId, projectId: NO.projectId, element: NO.type === "concrete" ? NO.element : "", items: items.map(i => ({ ...i, price: direct ? (+prod(i.productId).price || 0) : null })), date: NO.date, time: NO.time, pump: NO.type === "concrete" && !!NO.pump, slump: NO.slump, plantId: NO.plantId, notes: NO.notes, status: "new", createdBy: me.id, history: [{ status: "new", by: me.id, at: BM.now(), note: "" }] };
  if (direct) { o.status = "quoted"; o.validUntil = BM.today(co().quoteDays || 7); o.history.push({ status: "quoted", by: me.id, at: BM.now(), note: "" }); }
  await S.put("orders", o); NO = null; toast("تم إنشاء الطلب " + o.no); location.hash = "#/order/" + o.id;
}

/* ---------- تفاصيل الطلب ---------- */
function orderView(id) {
  const o = S.get("orders", id);
  if (!o || !visibleOrders().some(x => x.id === id)) return shell("orders", "الطلب غير موجود", `<p class="empty card">لا يمكنك عرض هذا الطلب.</p>`);
  const c = cust(o.customerId), p = proj(o.projectId), t = totals(o), flow = BM.FLOW[o.type], idx = flow.indexOf(o.status);
  const tks = ordTickets(o.id), dq = deliveredQty(o), orderedConcrete = (o.items.find(i => prod(i.productId).cat === "concrete") || {}).qty || 0;
  const smp = S.list("samples").filter(s => s.orderId === o.id);
  const inv = S.list("invoices").find(i => i.orderId === o.id);
  const isOwner = me.role === "customer" && o.customerId === me.customerId;
  const A = [];
  const s = o.status;
  if (s === "new" && can("orders.quote")) A.push(["quote", "إصدار عرض السعر", "pri"]);
  if (s === "quoted" && (isOwner || can("orders.accept"))) A.push(["accept", "اعتماد العرض", "pri"]);
  if (s === "quoted" && isOwner) A.push(["reject", "رفض العرض", "ghost"]);
  if (s === "quoted" && can("orders.quote")) A.push(["quote", "تعديل العرض", "ghost"]);
  if ((s === "accepted" || s === "credit_hold") && can("orders.approve_credit")) { A.push(["credit-ok", "اعتماد مالي", "pri"]); if (s === "accepted") A.push(["credit-hold", "إيقاف", "ghost"]); }
  if (s === "credit_ok" && o.type === "concrete" && can("orders.schedule")) A.push(["schedule", "جدولة وإسناد الخلاطات", "pri"]);
  if (s === "credit_ok" && o.type === "products" && can("store.prepare")) A.push(["prepare", "بدء التجهيز", "pri"]);
  if (s === "preparing" && can("store.prepare")) A.push(["ship", "شحن الطلب", "pri"]);
  if (["scheduled", "in_progress"].includes(s) && can("tickets.manage")) A.push(["add-ticket", "إضافة حمولة", "ghost"]);
  if (["scheduled", "in_progress"].includes(s) && o.type === "concrete" && can("tickets.manage")) A.push(["finish", "إنهاء التوريد", "ghost"]);
  if (s === "delivered" && can("invoices.manage")) A.push(["invoice", "إصدار الفاتورة", "pri"]);
  if (s === "invoiced" && can("invoices.manage") && inv) A.push(["pay", "تسجيل دفعة", "pri"]);
  if (["new", "quoted", "accepted", "credit_hold", "credit_ok"].includes(s) && (can("orders.cancel") || (isOwner && ["new", "quoted"].includes(s)))) A.push(["cancel", "إلغاء الطلب", "danger"]);
  if (["delivered", "invoiced", "paid", "cancelled", "rejected"].includes(s) && can("orders.create") && (isOwner || me.role !== "customer")) A.push(["reorder", "تكرار الطلب", "ghost"]);
  const msg = `السلام عليكم ${c.name}،\nتحديث طلبكم ${o.no} لدى بيتومكس: ${BM.STATUS[s][0]}.\nالمشروع: ${p.name}\n${mainProduct(o)}\nالتاريخ: ${o.date} ${o.time || ""}`;
  const waC = me.role !== "customer" ? wa(c.phone, msg) : null;
  const waCo = me.role === "customer" ? wa(co().whatsapp, `استفسار عن الطلب ${o.no}`) : null;
  const body = `
  <div class="ohead card">
    <div><div class="ono">${esc(o.no)} ${chip(s)}</div><p class="mut">${o.type === "concrete" ? "طلب خرسانة جاهزة" : "طلب منتجات أسمنتية"} · أُنشئ بواسطة ${esc(user(o.createdBy).name)}</p></div>
    <div class="acts">${A.map(a => `<button class="btn ${a[2]}" data-act="o-${a[0]}" data-id="${o.id}">${a[1]}</button>`).join("")}${waC ? `<a class="btn wa" href="${waC}" target="_blank" rel="noopener">${ic("wa", 18)}واتساب العميل</a>` : ""}${waCo ? `<a class="btn wa" href="${waCo}" target="_blank" rel="noopener">${ic("wa", 18)}تواصل مع المصنع</a>` : ""}</div>
  </div>
  ${["cancelled", "rejected"].includes(s) ? "" : `<div class="stepper card">${flow.map((k, i) => `<div class="st ${i < idx ? "done" : i === idx ? "cur" : ""}${s === "credit_hold" && k === "credit_ok" ? " hold" : ""}"><i>${i < idx ? "✓" : i + 1}</i><span>${esc(s === "credit_hold" && k === "credit_ok" ? "موقوف ماليًا" : BM.STATUS[k][0])}</span></div>`).join("")}</div>`}
  <div class="grid2">
    <section class="card"><h2>التفاصيل</h2><dl class="dl">
      <dt>العميل</dt><dd>${esc(c.name)}</dd><dt>المشروع</dt><dd>${esc(p.name)}${p.map ? ` · <a href="${esc(p.map)}" target="_blank" rel="noopener">الخريطة</a>` : ""}</dd>
      <dt>مسؤول الموقع</dt><dd>${esc(p.contact || "—")} ${p.phone ? `<span dir="ltr">${esc(p.phone)}</span>` : ""}</dd>
      <dt>${o.type === "concrete" ? "تاريخ الصبّة" : "تاريخ التسليم"}</dt><dd>${fmtDate(o.date)} · ${esc(o.time || "—")}</dd>
      ${o.type === "concrete" ? `<dt>العنصر</dt><dd>${esc(o.element || "—")}</dd><dt>الهبوط</dt><dd>${esc(o.slump || "—")} مم</dd><dt>مضخة</dt><dd>${o.pump ? "نعم" : "لا"}</dd>` : ""}
      <dt>المحطة</dt><dd>${esc(plant(o.plantId).name)}</dd>${o.notes ? `<dt>ملاحظات</dt><dd>${esc(o.notes)}</dd>` : ""}
      ${o.validUntil && s === "quoted" ? `<dt>صلاحية العرض</dt><dd>${fmtDate(o.validUntil)}</dd>` : ""}
    </dl></section>
    <section class="card"><h2>البنود والسعر</h2><table class="tbl sm"><thead><tr><th>البند</th><th class="n">الكمية</th><th class="n">السعر</th><th class="n">المجموع</th></tr></thead><tbody>
      ${o.items.map(i => `<tr><td>${esc(prod(i.productId).name)}</td><td class="n nw">${num(i.qty, 1)} ${esc(prod(i.productId).unit)}</td><td class="n">${i.price != null ? num(i.price) : "—"}</td><td class="n">${i.price != null ? num(i.qty * i.price) : "—"}</td></tr>`).join("")}
    </tbody></table>
    ${t.priced ? `<div class="tot"><span>قبل الضريبة</span><b>${money(t.sub)}</b><span>الضريبة</span><b>${money(t.vat)}</b><span class="big">الإجمالي</span><b class="big">${money(t.total)}</b></div>` : `<p class="mut">السعر يظهر بعد إصدار عرض السعر.</p>`}
    ${o.type === "concrete" && dq != null && tks.length ? `<div class="prog"><span>المسلّم ${num(dq, 1)} من ${num(orderedConcrete, 1)} م³</span><div class="bar"><i style="width:${Math.min(100, dq / (orderedConcrete || 1) * 100)}%"></i></div></div>` : ""}
    </section>
  </div>
  ${tks.some(k => ACTIVE.includes(k.status) || k.status === "assigned") || (["scheduled", "in_progress", "shipped"].includes(s)) ? `<section class="card"><div class="h2row"><h2>تتبّع الشاحنات</h2>${me.role !== "customer" && c.phone ? `<a class="btn wa sm" target="_blank" rel="noopener" href="${wa(c.phone, "السلام عليكم " + c.name + "،\nتتبّع شاحنات طلبكم " + o.no + " مباشرة من بوابة بيتومكس:\n" + location.href.split("#")[0] + "#/order/" + o.id + (activeTickets([o.id]).map(t => "\n" + veh(t.vehicleId).code + ": " + etaTxt(etaInfo(t))).join("")))}">${ic("wa", 16)}أرسل رابط التتبّع للعميل</a>` : ""}</div>
    ${hasLL(p) ? `<div class="map" data-map="order:${o.id}"></div>` : `<p class="warn">موقع المشروع غير محدد على الخريطة. ${me.role === "customer" || can("customers.manage") ? `<button class="link" data-act="p-edit" data-id="${p.id}">حدّده الآن</button>` : ""}</p>`}
    ${trackRows([o.id])}${S.mode === "demo" ? `<p class="mut sm">في النسخة التجريبية تتحرك الشاحنة بمحاكاة. في التشغيل الفعلي يأتي الموقع من جوال السائق.</p>` : ""}</section>` : ""}
  ${tks.length ? `<section class="card"><h2>${o.type === "concrete" ? "الحمولات" : "الشحنات"} وسندات التسليم</h2><div class="scroll"><table class="tbl sm"><thead><tr><th>السند</th><th>المركبة</th><th>السائق</th><th class="n">الكمية</th><th>الحالة</th><th>الأوقات</th>${o.type === "concrete" ? "<th>الهبوط</th><th>ماء مضاف</th>" : ""}<th>المستلم</th><th></th></tr></thead><tbody>
    ${tks.map(k => { const steps = BM.TICKET[o.type]; const lbl = (steps.find(x => x[0] === k.status) || [0, k.status])[1]; return `<tr><td><b>${esc(k.no)}</b></td><td>${esc(veh(k.vehicleId).code)}</td><td>${esc(user(k.driverId).name)}</td><td class="n nw">${num(k.qty, 1)}</td><td><span class="chip" style="--c:${k.status === "done" || k.status === "returned" ? "#1F8F4E" : k.status === "assigned" ? "#8E8E93" : "#B85400"}">${esc(lbl)}</span></td><td class="times">${steps.filter(x => k.times && k.times[x[0]]).map(x => `<span>${esc(x[1])} ${esc(k.times[x[0]])}</span>`).join("") || "—"}</td>${o.type === "concrete" ? `<td>${k.slump != null && k.slump !== "" ? esc(k.slump) + " مم" : "—"}</td><td>${k.water ? esc(k.water) + " لتر" : "—"}</td>` : ""}<td>${esc(k.receiver || "—")}</td><td class="nw">${can("qc.record") && o.type === "concrete" ? `<button class="btn ghost sm" data-act="t-slump" data-id="${k.id}">هبوط</button>` : ""}${can("tickets.manage") && k.status === "assigned" ? `<button class="btn ghost sm" data-act="t-del" data-id="${k.id}">حذف</button>` : ""}<button class="btn ghost sm" data-act="t-print" data-id="${k.id}">${ic("print", 16)}</button></td></tr>`; }).join("")}
  </tbody></table></div></section>` : ""}
  ${o.type === "concrete" && (smp.length || can("qc.record")) ? `<section class="card"><div class="h2row"><h2>الجودة — عينات المكعبات</h2><div class="acts">${smp.some(x => x.r28 != null) ? `<button class="btn ghost sm" data-act="q-cert" data-id="${o.id}">${ic("print", 16)} شهادة الجودة</button>` : ""}${can("qc.record") && tks.length ? `<button class="btn ghost sm" data-act="s-new" data-id="${o.id}">+ عينة</button>` : ""}</div></div>${smp.length ? sampleTable(smp) : `<p class="empty">لا توجد عينات بعد.</p>`}</section>` : ""}
  ${inv ? `<section class="card"><div class="h2row"><h2>الفاتورة ${esc(inv.no)}</h2><button class="btn ghost sm" data-act="i-print" data-id="${inv.id}">${ic("print", 16)} طباعة</button></div><div class="tot"><span>الإجمالي</span><b>${money(inv.total)}</b><span>المدفوع</span><b>${money(inv.paid || 0)}</b><span class="big">المتبقي</span><b class="big">${money(inv.total - (inv.paid || 0))}</b></div><p class="mut">تاريخ الاستحقاق: ${fmtDate(inv.due)}</p></section>` : ""}
  <section class="card"><h2>سجل الطلب</h2><ol class="hist">${(o.history || []).slice().reverse().map(h => `<li>${chip(h.status)}<span>${esc(user(h.by).name)}</span><small>${new Date(h.at).toLocaleString("ar-SA-u-ca-gregory-nu-latn", { dateStyle: "medium", timeStyle: "short" })}</small>${h.note ? `<em>${esc(h.note)}</em>` : ""}</li>`).join("")}</ol></section>`;
  return shell(me.role === "driver" ? "driver" : "orders", "الطلب " + o.no, body, `<a class="btn ghost" href="#/orders">رجوع</a>`);
}
function sampleTable(smp) {
  return `<div class="scroll"><table class="tbl sm"><thead><tr><th>العينة</th><th>السند</th><th>المكعبات</th><th>تاريخ الصب</th><th class="n">المطلوب</th><th class="n">٧ أيام</th><th class="n">٢٨ يوم</th><th>النتيجة</th><th></th></tr></thead><tbody>
  ${smp.map(s => { const tk = S.get("tickets", s.ticketId) || {}; const res = s.r28 == null ? `<span class="chip" style="--c:#8E8E93">بانتظار ٢٨ يوم</span>` : s.r28 >= s.fc ? `<span class="chip" style="--c:#1F8F4E">مطابقة</span>` : `<span class="chip" style="--c:#D70015">غير مطابقة</span>`;
    return `<tr><td><b>${esc(s.id.slice(-4).toUpperCase())}</b>${me.role !== "customer" ? `<small>${esc((S.get("orders", s.orderId) || {}).no || "")}</small>` : ""}</td><td>${esc(tk.no || "—")}</td><td>${esc(s.cubes)}</td><td>${fmtDate(s.cast)}</td><td class="n">${esc(s.fc)} MPa</td><td class="n">${s.r7 != null ? esc(s.r7) : "—"}</td><td class="n">${s.r28 != null ? esc(s.r28) : "—"}</td><td>${res}</td><td>${can("qc.record") ? `<button class="btn ghost sm" data-act="s-edit" data-id="${s.id}">النتائج</button>` : ""}</td></tr>`; }).join("")}</tbody></table></div>`;
}

/* ---------- إجراءات الطلب ---------- */
async function orderAction(act, id) {
  const o = S.get("orders", id); const c = cust(o.customerId);
  if (act === "quote") {
    modal("عرض السعر — " + o.no, o.items.map((i, k) => field(esc(prod(i.productId).name) + ` (${num(i.qty, 1)} ${esc(prod(i.productId).unit)})`, inp("p" + k, i.price ?? prod(i.productId).price, "number", 'step="0.01" min="0" required'))).join("") + field("صالح حتى", inp("valid", o.validUntil || BM.today(co().quoteDays || 7), "date")), async d => {
      o.items.forEach((i, k) => i.price = +d["p" + k] || 0); o.validUntil = d.valid; await setStatus(o, "quoted"); toast("تم إصدار عرض السعر");
    }, "إصدار العرض");
  }
  if (act === "accept") { await setStatus(o, "accepted", me.role === "customer" ? "" : "اعتمد نيابة عن العميل"); toast("تم اعتماد العرض"); render(); }
  if (act === "reject") { await setStatus(o, "rejected"); render(); }
  if (act === "credit-ok" || act === "credit-hold") {
    const ex = custExposure(o.customerId), t = totals(o), over = c.terms === "credit" && ex.inv + ex.open > (+c.creditLimit || 0);
    modal(act === "credit-ok" ? "الاعتماد المالي" : "إيقاف الطلب", `<dl class="dl"><dt>نوع العميل</dt><dd>${c.terms === "cash" ? "نقدي" : "آجل"}</dd><dt>الحد الائتماني</dt><dd>${money(c.creditLimit || 0)}</dd><dt>مستحقات قائمة</dt><dd>${money(ex.inv)}</dd><dt>طلبات مفتوحة (تشمل هذا)</dt><dd>${money(ex.open)}</dd><dt>قيمة هذا الطلب</dt><dd>${money(t.total)}</dd></dl>${over ? `<p class="warn">التعرض الائتماني يتجاوز الحد المسموح.</p>` : ""}${c.terms === "cash" ? `<p class="warn">عميل نقدي: تأكد من استلام الدفعة قبل الاعتماد.</p>` : ""}` + field("ملاحظة", inp("note", "")), async d => {
      await setStatus(o, act === "credit-ok" ? "credit_ok" : "credit_hold", d.note || (act === "credit-ok" && over ? "اعتماد استثنائي فوق الحد" : "")); toast("تم الحفظ");
    }, act === "credit-ok" ? "اعتماد" : "إيقاف");
  }
  if (act === "schedule") {
    const mixers = S.list("vehicles").filter(v => v.type === "mixer" && v.status === "active"), pumps = S.list("vehicles").filter(v => v.type === "pump" && v.status === "active");
    const qty = (o.items.find(i => prod(i.productId).cat === "concrete") || {}).qty || 0;
    const busy = v => S.list("tickets").filter(t => t.vehicleId === v.id && (S.get("orders", t.orderId) || {}).date === o.date && t.orderId !== o.id).length;
    modal("جدولة الصبّة — " + o.no, `<div class="g2">${field("المحطة", sel("plantId", (co().plants || []).map(p => [p.id, p.name]), o.plantId))}${field("الكمية (م³)", inp("qty", qty, "number", 'step="0.5"'))}${field("التاريخ", inp("date", o.date, "date"))}${field("وقت البدء", inp("time", o.time, "time"))}</div>
      <fieldset class="fs"><legend>الخلاطات المسندة</legend>${mixers.map(v => `<label class="chk"><input type="checkbox" name="m:${v.id}" ${v.driverId ? "checked" : ""}> ${esc(v.code)} · ${v.capacity} م³ · ${esc(user(v.driverId).name)}${busy(v) ? ` <em class="warn-i">لديها ${busy(v)} حمولة في نفس اليوم</em>` : ""}</label>`).join("") || "لا توجد خلاطات متاحة"}</fieldset>
      ${o.pump ? field("المضخة", sel("pumpId", [["", "بدون"], ...pumps.map(v => [v.id, v.code])], pumps[0] && pumps[0].id)) : ""}
      ${field("سعة الحمولة (م³)", inp("load", co().mixerDefault || 10, "number", 'step="0.5" min="1"'))}`, async (d, f) => {
      const ms = mixers.filter(v => f.querySelector(`[name="m:${v.id}"]`).checked);
      if (!ms.length) throw new Error("اختر خلاطة واحدة على الأقل");
      o.plantId = d.plantId; o.date = d.date; o.time = d.time; o.pumpId = d.pumpId || null;
      let left = +d.qty, k = 0; const load = +d.load || 10;
      while (left > 0.01) { const v = ms[k % ms.length], q = Math.min(load, left); await S.put("tickets", { id: BM.uid("t"), orderId: o.id, no: nextNo("tickets", "DT", 5000), vehicleId: v.id, driverId: v.driverId, qty: q, status: "assigned", times: {} }); left -= q; k++; }
      await setStatus(o, "scheduled", k + " حمولة"); toast("تمت الجدولة وتوليد " + k + " حمولة");
    }, "جدولة");
  }
  if (act === "add-ticket") {
    const vs = S.list("vehicles").filter(v => v.status === "active" && (o.type === "concrete" ? v.type === "mixer" : v.type !== "mixer" && v.type !== "pump"));
    modal("إضافة حمولة", field("المركبة", sel("v", vs.map(v => [v.id, v.code + " · " + user(v.driverId).name]))) + field("الكمية", inp("q", co().mixerDefault || 10, "number", 'step="0.5"')), async d => {
      const v = S.get("vehicles", d.v); await S.put("tickets", { id: BM.uid("t"), orderId: o.id, no: nextNo("tickets", "DT", 5000), vehicleId: v.id, driverId: v.driverId, qty: +d.q, status: "assigned", times: {} }); toast("تمت الإضافة");
    });
  }
  if (act === "finish") { if (ordTickets(o.id).some(t => !["done", "returned"].includes(t.status) && t.status !== "assigned")) return toast("بعض الحمولات ما زالت في الطريق", true); for (const t of ordTickets(o.id).filter(t => t.status === "assigned")) await S.del("tickets", t.id); await setStatus(o, "delivered", "إنهاء التوريد بالكمية المسلّمة"); render(); }
  if (act === "prepare") { await setStatus(o, "preparing"); render(); }
  if (act === "ship") {
    const vs = S.list("vehicles").filter(v => v.status === "active" && (v.type === "flatbed" || v.type === "tipper"));
    modal("شحن الطلب " + o.no, field("المركبة", sel("v", vs.map(v => [v.id, v.code + " · " + BM.VEHICLES[v.type] + " · " + user(v.driverId).name]))) + field("السائق", sel("d", S.list("users").filter(u => u.role === "driver").map(u => [u.id, u.name]), (vs[0] || {}).driverId)) + `<p class="mut sm">يُختار سائق المركبة تلقائيًا، ويمكنك تغييره.</p>`, async d => {
      const total = o.items.reduce((s, i) => s + (+i.qty || 0), 0);
      await S.put("tickets", { id: BM.uid("t"), orderId: o.id, no: nextNo("tickets", "DT", 5000), vehicleId: d.v, driverId: d.d, qty: total, status: "assigned", times: {} });
      await setStatus(o, "shipped"); toast("تم إسناد الشحنة");
    }, "شحن");
  }
  if (act === "invoice") {
    const lines = o.items.map(i => { const p = prod(i.productId); const q = p.cat === "concrete" ? (deliveredQty(o) || 0) : i.qty; return { name: p.name, qty: q, unit: p.unit, price: +i.price || 0 }; }).filter(l => l.qty > 0);
    const sub = lines.reduce((s, l) => s + l.qty * l.price, 0), vat = sub * (co().vatRate ?? .15);
    modal("إصدار الفاتورة", `<table class="tbl sm"><thead><tr><th>البند</th><th class="n">الكمية المسلّمة</th><th class="n">السعر</th></tr></thead><tbody>${lines.map(l => `<tr><td>${esc(l.name)}</td><td class="n">${num(l.qty, 1)} ${esc(l.unit)}</td><td class="n">${num(l.price)}</td></tr>`).join("")}</tbody></table><div class="tot"><span>قبل الضريبة</span><b>${money(sub)}</b><span>الضريبة</span><b>${money(vat)}</b><span class="big">الإجمالي</span><b class="big">${money(sub + vat)}</b></div>` + field("تاريخ الاستحقاق", inp("due", BM.today(c.terms === "cash" ? 0 : 30), "date")), async d => {
      await S.put("invoices", { id: BM.uid("i"), no: nextNo("invoices", "INV", 3000), orderId: o.id, customerId: o.customerId, date: BM.today(), issuedAt: BM.now(), due: d.due, lines, subtotal: sub, vat, total: sub + vat, paid: 0 });
      await setStatus(o, "invoiced"); toast("تم إصدار الفاتورة");
    }, "إصدار");
  }
  if (act === "pay") payModal(S.list("invoices").find(i => i.orderId === o.id));
  if (act === "reorder") reorder(o.id);
  if (act === "cancel") modal("إلغاء الطلب " + o.no, field("السبب", inp("note", "", "text", "required")), async d => { await setStatus(o, me.role === "customer" ? "cancelled" : "cancelled", d.note); toast("تم الإلغاء"); }, "تأكيد الإلغاء");
}
function payModal(inv) {
  modal("تسجيل دفعة — " + inv.no, `<p class="mut">المتبقي: ${money(inv.total - (inv.paid || 0))}</p>` + field("المبلغ", inp("amount", num(inv.total - (inv.paid || 0)).replace(/,/g, ""), "number", 'step="0.01" min="0.01" required')) + field("الطريقة", sel("method", [["تحويل بنكي", "تحويل بنكي"], ["نقدًا", "نقدًا"], ["شيك", "شيك"], ["شبكة", "شبكة"]])) + field("مرجع", inp("ref", "")), async d => {
    const a = +d.amount; if (!(a > 0)) throw new Error("أدخل مبلغًا صحيحًا");
    await S.put("payments", { id: BM.uid("p"), invoiceId: inv.id, customerId: inv.customerId, amount: a, method: d.method, ref: d.ref, date: BM.today() });
    inv.paid = (inv.paid || 0) + a; await S.put("invoices", inv);
    const o = S.get("orders", inv.orderId); if (o && inv.paid >= inv.total - 0.01) await setStatus(o, "paid");
    toast("تم تسجيل الدفعة");
  }, "تسجيل");
}

/* ---------- السائق ---------- */
function driverView() {
  const mine = S.list("tickets").filter(t => can("tickets.manage") ? true : t.driverId === me.id);
  const open = mine.filter(t => { const o = S.get("orders", t.orderId); return o && !["returned"].includes(t.status) && !(o.type === "products" && t.status === "done"); });
  const doneToday = mine.filter(t => !open.includes(t) && (S.get("orders", t.orderId) || {}).date === BM.today());
  const card = t => { const o = S.get("orders", t.orderId), p = proj(o.projectId), steps = BM.TICKET[o.type], i = steps.findIndex(x => x[0] === t.status), nx = steps[i + 1];
    return `<article class="dcard"><div class="dtop"><b>${esc(t.no)}</b><span class="chip" style="--c:#B85400">${esc(steps[i] ? steps[i][1] : t.status)}</span></div>
    <h3>${esc(p.name)}</h3><p class="mut">${esc(cust(o.customerId).name)} · ${fmtDate(o.date)} ${esc(o.time || "")}</p>
    <p><b>${num(t.qty, 1)}</b> ${o.type === "concrete" ? "م³ — " + esc(mainProduct(o).split(" · ")[0]) : "— " + esc(o.items.map(x => prod(x.productId).name).join("، "))}${o.type === "concrete" ? " · " + esc(veh(t.vehicleId).code) : ""}</p>
    <div class="dlinks">${p.phone ? `<a class="btn ghost" href="tel:${esc(p.phone)}">${ic("phone", 18)}الموقع</a><a class="btn ghost" href="${wa(p.phone, "السلام عليكم، سائق بيتومكس — السند " + t.no + ": " + (nx ? nx[1] : ""))}" target="_blank" rel="noopener">${ic("wa", 18)}واتساب</a>` : ""}${p.map ? `<a class="btn ghost" href="${esc(p.map)}" target="_blank" rel="noopener">${ic("pin", 18)}الخريطة</a>` : ""}</div>
    ${t.status === "departed" ? `<div class="share ${WATCH_T === t.id ? "on" : ""}"><b>${WATCH_T === t.id ? "مشاركة الموقع مفعّلة" : "مشاركة الموقع متوقفة"}</b><small data-share="${t.id}">${WATCH_T === t.id ? (NATIVE ? "يعمل في الخلفية حتى والشاشة مقفلة" : "خلّ هذه الصفحة مفتوحة أثناء القيادة") : "فعّلها ليتابعك المصنع والعميل"}</small>${WATCH_T === t.id ? "" : `<button class="btn ghost sm" data-act="share-on" data-id="${t.id}">تفعيل</button>`}</div><p class="eta" data-eta="${t.id}">${esc(etaTxt(etaInfo(t)))}</p>` : ""}
    ${nx && (t.driverId === me.id || can("tickets.manage")) ? `<button class="btn pri big" data-act="t-next" data-id="${t.id}">${esc(nx[1])}</button>` : ""}
    <a class="more" href="#/order/${o.id}">تفاصيل الطلب</a></article>`; };
  const body = `<div class="dgrid">${open.map(card).join("") || `<p class="empty card">لا توجد حمولات مسندة لك الآن.</p>`}</div>${doneToday.length ? `<h2 class="sub2">المنجزة اليوم</h2><div class="dgrid">${doneToday.map(card).join("")}</div>` : ""}`;
  return shell("driver", "حمولاتي", body);
}
async function ticketNext(id) {
  const t = S.get("tickets", id), o = S.get("orders", t.orderId), steps = BM.TICKET[o.type], i = steps.findIndex(x => x[0] === t.status), nx = steps[i + 1];
  if (!nx) return;
  const go = async extra => {
    Object.assign(t, extra || {}); t.status = nx[0]; t.times = t.times || {}; t.times[nx[0]] = nowTime(); t.ts = t.ts || {}; t.ts[nx[0]] = BM.now(); await S.put("tickets", t);
    if (nx[0] === "departed" && t.driverId === me.id) startShare(t);
    if (nx[0] !== "departed" && WATCH_T === t.id) stopShare();
    if (o.status === "scheduled" && nx[0] === "loading") await setStatus(o, "in_progress");
    if (nx[0] === "done" && o.type === "products") { for (const it of o.items) { const p = S.get("catalog", it.productId); if (p && p.stock != null) { p.stock = Math.max(0, p.stock - it.qty); await S.put("catalog", p); await S.put("stocklog", { id: BM.uid("sl"), productId: p.id, date: BM.today(), qty: -it.qty, kind: "صرف لطلب", note: o.no, by: me.id }); } } }
    const all = ordTickets(o.id); const fin = x => x.status === "done" || x.status === "returned";
    if (nx[0] === "done" && all.every(fin) && ["in_progress", "shipped", "scheduled"].includes(o.status)) await setStatus(o, "delivered");
    toast(nx[1] + " · " + t.times[nx[0]]); render();
  };
  if (nx[0] === "done") modal(nx[1] + " — " + t.no, field("اسم المستلم", inp("receiver", t.receiver || proj(o.projectId).contact || "", "text", "required")) + (o.type === "concrete" ? field("ماء مضاف بالموقع بطلب العميل (لتر)", inp("water", 0, "number", 'min="0"')) : ""), async d => { if (!d.receiver.trim()) throw new Error("اكتب اسم المستلم"); await go({ receiver: d.receiver, water: +d.water || 0 }); }, "تأكيد");
  else await go();
}

/* ---------- الجدولة والتوزيع ---------- */
let DD = BM.today();
function dispatchView() {
  const L = S.list("orders");
  const waiting = L.filter(o => (o.status === "credit_ok") || o.status === "preparing");
  const day = L.filter(o => o.date === DD && ["scheduled", "in_progress", "shipped", "delivered"].includes(o.status)).sort((a, b) => (a.time || "").localeCompare(b.time || ""));
  const vs = S.list("vehicles");
  const vload = v => S.list("tickets").filter(t => t.vehicleId === v.id && (S.get("orders", t.orderId) || {}).date === DD);
  const body = `<div class="filters"><label class="fld inline"><span>اليوم</span>${inp("dd", DD, "date", 'data-act-change="dd"')}</label><button class="btn ghost" data-act="dd-today">اليوم</button></div>
  <section class="card"><h2>مخطط الأسطول الزمني — ${fmtDate(DD)}</h2>${ganttHTML(DD)}</section>
  <section class="card"><h2>الخريطة الحية للأسطول</h2><div class="map tall" data-map="live"></div>${trackRows(day.map(o => o.id))}</section>
  <div class="grid2 wide1">
    <section class="card"><h2>صبّات وشحنات ${fmtDate(DD)}</h2>${day.length ? day.map(o => { const tk = ordTickets(o.id); return `<div class="drow"><a href="#/order/${o.id}" class="dt"><b>${esc(o.time || "—")}</b><span>${esc(o.no)} · ${esc(proj(o.projectId).name)}</span><small>${esc(mainProduct(o))} · ${esc(plant(o.plantId).name)}${o.pump ? " · مضخة" : ""}</small></a><div class="tks">${tk.map(t => `<span class="tk s-${t.status}" title="${esc(t.no)}">${esc(veh(t.vehicleId).code)}</span>`).join("")}</div>${chip(o.status)}</div>`; }).join("") : `<p class="empty">لا توجد صبّات في هذا اليوم.</p>`}</section>
    <section class="card"><h2>بانتظار الجدولة أو التجهيز</h2>${waiting.length ? `<ul class="rows">${waiting.map(o => `<li><a href="#/order/${o.id}"><b>${esc(o.no)}</b> · ${esc(cust(o.customerId).name)}<small>${esc(mainProduct(o))} · مطلوب ${fmtDate(o.date)}</small></a>${chip(o.status)}</li>`).join("")}</ul>` : `<p class="empty">لا يوجد.</p>`}
      <h2 style="margin-top:22px">حالة الأسطول في هذا اليوم</h2><ul class="rows">${vs.map(v => { const l = vload(v); return `<li><span><b>${esc(v.code)}</b> · ${esc(BM.VEHICLES[v.type])}<small>${esc(user(v.driverId).name)}</small></span><span class="tag ${v.status !== "active" ? "off" : ""}">${v.status !== "active" ? "صيانة" : l.length ? l.length + " حمولة" : "متاحة"}</span></li>`; }).join("")}</ul></section>
  </div>`;
  return shell("dispatch", "الجدولة والتوزيع", body);
}

/* ---------- الجودة ---------- */
function qcView() {
  const smp = S.list("samples").slice().reverse();
  const pending = smp.filter(s => s.r28 == null), fails = smp.filter(s => s.r28 != null && s.r28 < s.fc);
  const body = `<div class="kpis"><div class="kpi"><span>اختبارات مستحقة</span><b style="color:${testsDue().length ? "#B85400" : "inherit"}">${testsDue().length}</b></div><div class="kpi"><span>عينات بانتظار النتائج</span><b>${pending.length}</b></div><div class="kpi"><span>عينات غير مطابقة</span><b style="color:${fails.length ? "#D70015" : "inherit"}">${fails.length}</b></div><div class="kpi"><span>إجمالي العينات</span><b>${smp.length}</b></div></div>
  ${(() => { const D = testsDue(); return D.length ? `<section class="card alerts"><h2>${ic("bell", 18)} اختبارات مستحقة الآن (${D.length})</h2><ul class="rows">${D.map(([x, d]) => `<li><a href="#/order/${x.orderId}"><b>كسر مكعبات ${d} يوم — ${esc((S.get("orders", x.orderId) || {}).no || "")}</b><small>صُبّت ${fmtDate(x.cast)} · ${esc(x.cubes)} مكعبات</small></a><button class="btn ghost sm" data-act="s-edit" data-id="${x.id}">إدخال النتيجة</button></li>`).join("")}</ul></section>` : ""; })()}
  <section class="card"><h2>سجل العينات</h2>${smp.length ? sampleTable(smp) : `<p class="empty">لا توجد عينات.</p>`}</section>
  <p class="mut sm">تُضاف العينات من صفحة الطلب بعد تحميل الحمولة. الحكم: نتيجة ٢٨ يوم ≥ المقاومة المطلوبة للدرجة.</p>`;
  return shell("qc", "الجودة والمختبر", body);
}
function sampleModal(orderId, s) {
  const o = S.get("orders", orderId), tks = ordTickets(orderId), g = prod((o.items.find(i => prod(i.productId).cat === "concrete") || {}).productId);
  s = s || { id: BM.uid("s"), orderId, ticketId: (tks[0] || {}).id, cubes: 6, fc: g.fc || 30, cast: o.date, r7: null, r28: null };
  modal("عينة مكعبات — " + o.no, `<div class="g2">${field("السند", sel("ticketId", tks.map(t => [t.id, t.no + " · " + veh(t.vehicleId).code]), s.ticketId))}${field("عدد المكعبات", inp("cubes", s.cubes, "number"))}${field("تاريخ الصب", inp("cast", s.cast, "date"))}${field("المقاومة المطلوبة (MPa)", inp("fc", s.fc, "number", 'step="0.5"'))}${field("نتيجة ٧ أيام (MPa)", inp("r7", s.r7 ?? "", "number", 'step="0.1"'))}${field("نتيجة ٢٨ يوم (MPa)", inp("r28", s.r28 ?? "", "number", 'step="0.1"'))}</div>`, async d => {
    Object.assign(s, { ticketId: d.ticketId, cubes: +d.cubes, cast: d.cast, fc: +d.fc, r7: d.r7 === "" ? null : +d.r7, r28: d.r28 === "" ? null : +d.r28 });
    await S.put("samples", s); toast(s.r28 != null && s.r28 < s.fc ? "تنبيه: النتيجة غير مطابقة" : "تم الحفظ", s.r28 != null && s.r28 < s.fc);
  });
}

/* ---------- المالية ---------- */
let FT = "credit";
function financeView() {
  const L = S.list("orders");
  const tabs = [["credit", "الاعتماد المالي", "orders.approve_credit"], ["inv", "الفواتير", "invoices.manage"], ["bal", "أرصدة العملاء", "invoices.manage"]].filter(t => can(t[2]));
  if (!tabs.find(t => t[0] === FT)) FT = tabs[0][0];
  let inner = "";
  if (FT === "credit") { const q = L.filter(o => o.status === "accepted" || o.status === "credit_hold"); inner = q.length ? `<div class="card flush"><table class="tbl"><thead><tr><th>الطلب</th><th>العميل</th><th>النوع</th><th class="n">القيمة</th><th class="n">التعرض الحالي</th><th class="n">الحد</th><th>الحالة</th></tr></thead><tbody>${q.map(o => { const c = cust(o.customerId), ex = custExposure(o.customerId); return `<tr data-href="#/order/${o.id}"><td><a href="#/order/${o.id}"><b>${esc(o.no)}</b></a></td><td>${esc(c.name)}</td><td>${c.terms === "cash" ? "نقدي" : "آجل"}</td><td class="n">${money(totals(o).total)}</td><td class="n ${ex.total > c.creditLimit && c.terms === "credit" ? "bad" : ""}">${money(ex.total)}</td><td class="n">${money(c.creditLimit || 0)}</td><td>${chip(o.status)}</td></tr>`; }).join("")}</tbody></table></div>` : `<p class="empty card">لا توجد طلبات بانتظار الاعتماد.</p>`; }
  if (FT === "inv") { const I = S.list("invoices").slice().reverse(); inner = `<div class="card flush"><div class="scroll"><table class="tbl"><thead><tr><th>الفاتورة</th><th>العميل</th><th>الطلب</th><th>التاريخ</th><th>الاستحقاق</th><th class="n">الإجمالي</th><th class="n">المتبقي</th><th></th></tr></thead><tbody>${I.map(i => { const rem = i.total - (i.paid || 0), late = rem > 0.01 && i.due < BM.today(); return `<tr><td><b>${esc(i.no)}</b></td><td>${esc(cust(i.customerId).name)}</td><td><a href="#/order/${i.orderId}">${esc((S.get("orders", i.orderId) || {}).no || "")}</a></td><td>${fmtDate(i.date)}</td><td class="${late ? "bad" : ""}">${fmtDate(i.due)}${late ? " · متأخرة" : ""}</td><td class="n">${money(i.total)}</td><td class="n">${rem > 0.01 ? money(rem) : `<span class="chip" style="--c:#1F8F4E">مسددة</span>`}</td><td class="nw">${rem > 0.01 ? `<button class="btn ghost sm" data-act="i-pay" data-id="${i.id}">دفعة</button>` : ""}<button class="btn ghost sm" data-act="i-print" data-id="${i.id}">${ic("print", 16)}</button></td></tr>`; }).join("") || `<tr><td colspan="8" class="empty">لا توجد فواتير.</td></tr>`}</tbody></table></div></div>`; }
  if (FT === "bal") inner = `<div class="card flush"><div class="scroll"><table class="tbl"><thead><tr><th>العميل</th><th>النوع</th><th class="n">المستحق</th><th class="n">غير مستحق</th><th class="n">1–30</th><th class="n">31–60</th><th class="n">61–90</th><th class="n">+90</th><th class="n">المتاح من الحد</th><th></th></tr></thead><tbody>${S.list("customers").map(c => { const ex = custExposure(c.id), av = (+c.creditLimit || 0) - ex.total, ag = aging(c.id); return `<tr><td><b>${esc(c.name)}</b></td><td>${c.terms === "cash" ? "نقدي" : "آجل"}</td><td class="n">${money(ex.inv)}</td>${ag.map((x, k) => `<td class="n ${k >= 2 && x > 0 ? "bad" : ""}">${x ? num(x) : "—"}</td>`).join("")}<td class="n ${av < 0 && c.terms === "credit" ? "bad" : ""}">${c.terms === "credit" ? money(av) : "—"}</td><td><button class="btn ghost sm" data-act="stmt" data-id="${c.id}">${ic("print", 16)}كشف حساب</button></td></tr>`; }).join("")}</tbody></table></div></div><p class="mut sm">الأعمار محسوبة بعدد أيام التأخير بعد تاريخ الاستحقاق.</p>`;
  return shell("finance", "المالية", `<div class="seg">${tabs.map(t => `<button data-act="ft" data-v="${t[0]}" class="${FT === t[0] ? "on" : ""}">${t[1]}</button>`).join("")}</div>${inner}`);
}
function invoicesCustomerView() {
  const I = S.list("invoices").filter(i => i.customerId === me.customerId).slice().reverse(), due = I.reduce((s, i) => s + i.total - (i.paid || 0), 0);
  const body = `<div class="kpis"><div class="kpi"><span>إجمالي المستحق</span><b>${money(due)}</b></div><div class="kpi"><span>عدد الفواتير</span><b>${I.length}</b></div></div>
  <div class="card flush"><table class="tbl"><thead><tr><th>الفاتورة</th><th>الطلب</th><th>التاريخ</th><th>الاستحقاق</th><th class="n">الإجمالي</th><th class="n">المتبقي</th><th></th></tr></thead><tbody>${I.map(i => `<tr><td><b>${esc(i.no)}</b></td><td><a href="#/order/${i.orderId}">${esc((S.get("orders", i.orderId) || {}).no || "")}</a></td><td>${fmtDate(i.date)}</td><td>${fmtDate(i.due)}</td><td class="n">${money(i.total)}</td><td class="n">${money(i.total - (i.paid || 0))}</td><td><button class="btn ghost sm" data-act="i-print" data-id="${i.id}">${ic("print", 16)}</button></td></tr>`).join("") || `<tr><td colspan="7" class="empty">لا توجد فواتير.</td></tr>`}</tbody></table></div>`;
  return shell("invoices", "فواتيري", body, `<button class="btn ghost" data-act="stmt" data-id="${me.customerId}">${ic("print", 18)}كشف حسابي</button>`);
}
function printDoc(html) {
  const w = document.createElement("div"); w.className = "printwrap"; w.innerHTML = `<div class="pdoc">${html}</div><div class="pbar noprint"><button class="btn ghost" data-act="pclose">إغلاق</button><button class="btn pri" data-act="pprint">${ic("print", 18)}طباعة</button></div>`;
  document.body.appendChild(w);
  w.querySelector('[data-act="pclose"]').onclick = () => w.remove();
  w.querySelector('[data-act="pprint"]').onclick = () => { try { window.print(); } catch (e) {} };
}
function docHead(title, no) { const c = co(); return `<div class="phead"><svg width="150" height="48" viewBox="0 0 1128 362"><use href="#bm-logo" width="1128" height="551"/></svg><div><h2>${esc(title)}</h2><b dir="ltr">${esc(no)}</b></div></div><p class="mut sm">${esc(c.name)}</p>`; }
function printInvoice(id) {
  const i = S.get("invoices", id), c = cust(i.customerId);
  printDoc(docHead("فاتورة ضريبية", i.no) + `<dl class="dl two"><dt>العميل</dt><dd>${esc(c.name)}</dd><dt>الرقم الضريبي للعميل</dt><dd>${esc(c.vat || "—")}</dd><dt>تاريخ الإصدار</dt><dd>${fmtDate(i.date)}</dd><dt>الاستحقاق</dt><dd>${fmtDate(i.due)}</dd></dl>
  <table class="tbl sm"><thead><tr><th>البند</th><th class="n">الكمية</th><th class="n">السعر</th><th class="n">المجموع</th></tr></thead><tbody>${i.lines.map(l => `<tr><td>${esc(l.name)}</td><td class="n">${num(l.qty, 1)} ${esc(l.unit)}</td><td class="n">${num(l.price)}</td><td class="n">${num(l.qty * l.price)}</td></tr>`).join("")}</tbody></table>
  <div class="tot"><span>قبل الضريبة</span><b>${money(i.subtotal)}</b><span>ضريبة القيمة المضافة</span><b>${money(i.vat)}</b><span class="big">الإجمالي</span><b class="big">${money(i.total)}</b><span>المدفوع</span><b>${money(i.paid || 0)}</b></div><p class="mut sm">نموذج فاتورة — يُربط بنظام الفوترة الإلكترونية المعتمد قبل الاستخدام الرسمي.</p>`);
}
function printTicket(id) {
  const t = S.get("tickets", id), o = S.get("orders", t.orderId), steps = BM.TICKET[o.type];
  printDoc(docHead("سند تسليم", t.no) + `<dl class="dl two"><dt>العميل</dt><dd>${esc(cust(o.customerId).name)}</dd><dt>المشروع</dt><dd>${esc(proj(o.projectId).name)}</dd><dt>الطلب</dt><dd>${esc(o.no)}</dd><dt>المنتج</dt><dd>${esc(mainProduct(o).split(" · ")[0])}</dd><dt>الكمية</dt><dd>${num(t.qty, 1)}</dd><dt>المركبة</dt><dd>${esc(veh(t.vehicleId).code)}</dd><dt>السائق</dt><dd>${esc(user(t.driverId).name)}</dd>${o.type === "concrete" ? `<dt>الهبوط</dt><dd>${esc(t.slump ?? "—")} مم</dd><dt>ماء مضاف بالموقع</dt><dd>${esc(t.water || 0)} لتر</dd>` : ""}</dl>
  <table class="tbl sm"><tbody>${steps.slice(1).map(s => `<tr><td>${esc(s[1])}</td><td class="n">${esc((t.times || {})[s[0]] || "—")}</td></tr>`).join("")}</tbody></table>
  <div class="sigs"><div>توقيع السائق</div><div>المستلم: ${esc(t.receiver || "")}</div></div>`);
}

/* ---------- العملاء والمشاريع ---------- */
function customersView() {
  const C = S.list("customers");
  const body = `<div class="card flush"><div class="scroll"><table class="tbl"><thead><tr><th>العميل</th><th>الجوال</th><th>المدينة</th><th>النوع</th><th class="n">الحد الائتماني</th><th>المشاريع</th><th></th></tr></thead><tbody>${C.map(c => `<tr><td><b>${esc(c.name)}</b>${c.active ? "" : "<small>موقوف</small>"}</td><td dir="ltr" class="nw">${esc(c.phone || "")}</td><td>${esc(c.city || "")}</td><td>${c.terms === "cash" ? "نقدي" : "آجل"}</td><td class="n">${money(c.creditLimit || 0)}</td><td>${S.list("projects").filter(p => p.customerId === c.id).map(p => `<button class="pill-s" data-act="p-edit" data-id="${p.id}">${esc(p.name)}</button>`).join("")}<button class="pill-s add" data-act="p-new" data-id="${c.id}">+ مشروع</button></td><td><button class="btn ghost sm" data-act="c-edit" data-id="${c.id}">تعديل</button></td></tr>`).join("")}</tbody></table></div></div>`;
  return shell("customers", "العملاء والمشاريع", body, `<button class="btn pri" data-act="c-new">${ic("plus", 18)}عميل جديد</button>`);
}
function customerModal(c) {
  const isNew = !c; c = c || { id: BM.uid("cus"), name: "", phone: "", city: "المدينة المنورة", terms: "cash", creditLimit: 0, vat: "", cr: "", active: true };
  modal(isNew ? "عميل جديد" : "تعديل العميل", `<div class="g2">${field("الاسم", inp("name", c.name, "text", "required"))}${field("الجوال (واتساب)", inp("phone", c.phone, "tel", 'placeholder="9665XXXXXXXX"'))}${field("المدينة", inp("city", c.city))}${field("نوع التعامل", sel("terms", [["cash", "نقدي"], ["credit", "آجل"]], c.terms))}${field("الحد الائتماني (ر.س)", inp("creditLimit", c.creditLimit, "number"))}${field("السجل التجاري", inp("cr", c.cr))}${field("الرقم الضريبي", inp("vat", c.vat))}</div><label class="chk"><input type="checkbox" name="active" ${c.active ? "checked" : ""}> نشط</label>`, async d => {
    if (!d.name.trim()) throw new Error("اكتب الاسم"); Object.assign(c, d, { creditLimit: +d.creditLimit || 0 }); await S.put("customers", c); toast("تم الحفظ");
  });
}
function projectModal(p, customerId, after) {
  const isNew = !p; p = p || { id: BM.uid("prj"), customerId, name: "", city: "المدينة المنورة", contact: "", phone: "", map: "" };
  modal(isNew ? "مشروع جديد" : "تعديل المشروع", `${field("اسم المشروع / الموقع", inp("name", p.name, "text", "required"))}<div class="g2">${field("المدينة / الحي", inp("city", p.city))}${field("مسؤول الموقع", inp("contact", p.contact))}${field("جوال الموقع", inp("phone", p.phone, "tel"))}${field("رابط الخريطة", inp("map", p.map, "url", 'placeholder="https://maps.google.com/…" data-geo-link'))}${field("خط العرض", inp("lat", p.lat ?? "", "text", 'inputmode="decimal" dir="ltr"'))}${field("خط الطول", inp("lng", p.lng ?? "", "text", 'inputmode="decimal" dir="ltr"'))}</div><div class="row"><button type="button" class="btn ghost sm" data-act="geo-fill">${ic("pin", 16)}استخدم موقعي الحالي</button><span class="mut sm">موقع المشروع يُستخدم لحساب وقت وصول الشاحنة وتسجيل الوصول تلقائيًا.</span></div>`, async d => {
    if (!d.name.trim()) throw new Error("اكتب اسم المشروع"); Object.assign(p, d, { lat: d.lat === "" ? null : +d.lat, lng: d.lng === "" ? null : +d.lng }); await S.put("projects", p); toast("تم الحفظ"); after && after(p);
  });
}
function projectsCustomerView() {
  const P = S.list("projects").filter(p => p.customerId === me.customerId);
  const body = `<div class="cards">${P.map(p => `<article class="card"><h3>${esc(p.name)}</h3><p class="mut">${esc(p.city || "")}</p><p>${esc(p.contact || "")} <span dir="ltr">${esc(p.phone || "")}</span></p><div class="acts"><button class="btn ghost sm" data-act="p-edit" data-id="${p.id}">تعديل</button>${p.map ? `<a class="btn ghost sm" href="${esc(p.map)}" target="_blank" rel="noopener">الخريطة</a>` : ""}</div></article>`).join("") || `<p class="empty card">أضف أول مشروع لك.</p>`}</div>`;
  return shell("projects", "مشاريعي", body, `<button class="btn pri" data-act="p-new" data-id="${me.customerId}">${ic("plus", 18)}مشروع جديد</button>`);
}

/* ---------- المنتجات ---------- */
function catalogView() {
  const C = S.list("catalog");
  const body = Object.entries(BM.CATS).map(([k, v]) => { const L = C.filter(p => p.cat === k); if (!L.length) return ""; return `<section class="card flush"><h2 class="pad">${esc(v)}</h2><table class="tbl"><thead><tr><th>المنتج</th><th>الوحدة</th><th class="n">السعر (ر.س)</th>${k !== "concrete" && k !== "service" ? `<th class="n">المخزون</th>` : ""}<th></th></tr></thead><tbody>${L.map(p => `<tr><td><b>${esc(p.name)}</b>${p.active ? "" : "<small>غير متاح</small>"}</td><td>${esc(p.unit)}</td><td class="n">${num(p.price)}</td>${k !== "concrete" && k !== "service" ? `<td class="n ${p.stock != null && p.stock < 500 ? "bad" : ""}">${p.stock != null ? num(p.stock, 0) : "—"}</td>` : ""}<td><button class="btn ghost sm" data-act="pr-edit" data-id="${p.id}">تعديل</button></td></tr>`).join("")}</tbody></table></section>`; }).join("") + `<p class="mut sm">${S.mode === "demo" ? "الأسعار في النسخة التجريبية افتراضية للتجربة فقط." : ""}</p>`;
  return shell("catalog", "المنتجات والأسعار والمخزون", body, `<button class="btn pri" data-act="pr-new">${ic("plus", 18)}منتج</button>`);
}
function productModal(p) {
  const isNew = !p; p = p || { id: BM.uid("pr"), cat: "block", name: "", unit: "حبة", price: 0, stock: 0, active: true };
  modal(isNew ? "منتج جديد" : "تعديل المنتج", `<div class="g2">${field("الاسم", inp("name", p.name, "text", "required"))}${field("الفئة", sel("cat", Object.entries(BM.CATS), p.cat))}${field("الوحدة", inp("unit", p.unit))}${field("السعر", inp("price", p.price, "number", 'step="0.01"'))}${field("المخزون (اتركه فارغًا لغير المخزّن)", inp("stock", p.stock ?? "", "number"))}${p.cat === "concrete" ? field("المقاومة المطلوبة MPa", inp("fc", p.fc || "", "number")) : ""}</div><label class="chk"><input type="checkbox" name="active" ${p.active ? "checked" : ""}> متاح للطلب</label>`, async d => {
    Object.assign(p, d, { price: +d.price || 0, stock: d.stock === "" ? null : +d.stock, fc: d.fc ? +d.fc : p.fc }); await S.put("catalog", p); toast("تم الحفظ");
  });
}

/* ---------- الأسطول ---------- */
function fleetView() {
  const V = S.list("vehicles");
  const body = `<div class="card flush"><table class="tbl"><thead><tr><th>الكود</th><th>النوع</th><th class="n">السعة</th><th>اللوحة</th><th>السائق</th><th>الحالة</th><th></th></tr></thead><tbody>${V.map(v => `<tr><td><b>${esc(v.code)}</b></td><td>${esc(BM.VEHICLES[v.type])}</td><td class="n">${v.capacity ? esc(v.capacity) : "—"}</td><td>${esc(v.plate || "—")}</td><td>${esc(user(v.driverId).name)}</td><td>${v.status === "active" ? `<span class="chip" style="--c:#1F8F4E">في الخدمة</span>` : `<span class="chip" style="--c:#D70015">صيانة</span>`}</td><td><button class="btn ghost sm" data-act="v-edit" data-id="${v.id}">تعديل</button></td></tr>`).join("")}</tbody></table></div>`;
  return shell("fleet", "الأسطول", body, `<button class="btn pri" data-act="v-new">${ic("plus", 18)}مركبة</button>`);
}
function vehicleModal(v) {
  const isNew = !v; v = v || { id: BM.uid("v"), code: "BM-", type: "mixer", capacity: 10, plate: "", driverId: null, status: "active" };
  modal(isNew ? "مركبة جديدة" : "تعديل المركبة", `<div class="g2">${field("الكود", inp("code", v.code, "text", "required"))}${field("النوع", sel("type", Object.entries(BM.VEHICLES), v.type))}${field("السعة (م³)", inp("capacity", v.capacity, "number", 'step="0.5"'))}${field("اللوحة", inp("plate", v.plate))}${field("السائق", sel("driverId", [["", "بدون"], ...S.list("users").filter(u => u.role === "driver").map(u => [u.id, u.name])], v.driverId))}${field("الحالة", sel("status", [["active", "في الخدمة"], ["maintenance", "صيانة"]], v.status))}</div>`, async d => {
    Object.assign(v, d, { capacity: +d.capacity || 0, driverId: d.driverId || null }); await S.put("vehicles", v); toast("تم الحفظ");
  });
}

/* ---------- المستخدمين والصلاحيات ---------- */
function usersView() {
  const U = S.list("users"), M = matrix(), roles = Object.keys(BM.ROLES);
  const body = `<section class="card flush"><h2 class="pad">المستخدمون</h2><div class="scroll"><table class="tbl"><thead><tr><th>الاسم</th><th>الدور</th><th>العميل المرتبط</th><th>الحالة</th><th></th></tr></thead><tbody>${U.map(u => `<tr><td><b>${esc(u.name)}</b></td><td>${esc(BM.ROLES[u.role])}</td><td>${u.customerId ? esc(cust(u.customerId).name) : "—"}</td><td>${u.active ? "نشط" : "موقوف"}</td><td><button class="btn ghost sm" data-act="u-edit" data-id="${u.id}">تعديل</button></td></tr>`).join("")}</tbody></table></div>${S.mode === "supabase" ? `<p class="mut sm pad">المستخدم الجديد يسجّل من صفحة الدخول، ثم تحدد دوره هنا.</p>` : ""}</section>
  <section class="card flush"><div class="h2row pad"><h2>مصفوفة الصلاحيات</h2><div class="acts"><button class="btn ghost sm" data-act="perm-reset">الافتراضي</button><button class="btn pri sm" data-act="perm-save">حفظ الصلاحيات</button></div></div>
  <div class="scroll"><table class="tbl mx"><thead><tr><th>الصلاحية</th>${roles.map(r => `<th>${esc(BM.ROLES[r])}</th>`).join("")}</tr></thead><tbody>${BM.PERMS.map(p => `<tr><td>${esc(p[1])}</td>${roles.map(r => `<td><input type="checkbox" aria-label="${esc(BM.ROLES[r] + " — " + p[1])}" data-perm="${r}|${p[0]}" ${(M[r] || []).includes(p[0]) ? "checked" : ""} ${r === "admin" && p[0] === "users.manage" ? "disabled" : ""}></td>`).join("")}</tr>`).join("")}</tbody></table></div></section>`;
  return shell("users", "المستخدمين والصلاحيات", body, S.mode === "demo" ? `<button class="btn pri" data-act="u-new">${ic("plus", 18)}مستخدم</button>` : "");
}
function userModal(u) {
  const isNew = !u; u = u || { id: BM.uid("u"), name: "", role: "sales", customerId: null, phone: "", active: true };
  modal(isNew ? "مستخدم جديد" : "تعديل المستخدم", `<div class="g2">${field("الاسم", inp("name", u.name, "text", "required"))}${field("الدور", sel("role", Object.entries(BM.ROLES), u.role))}${field("العميل المرتبط (لدور العميل)", sel("customerId", [["", "—"], ...S.list("customers").map(c => [c.id, c.name])], u.customerId))}${field("الجوال", inp("phone", u.phone, "tel"))}</div><label class="chk"><input type="checkbox" name="active" ${u.active ? "checked" : ""}> نشط</label>`, async d => {
    if (u.id === me.id && d.role !== "admin" && me.role === "admin") throw new Error("لا يمكنك تغيير دورك بنفسك");
    Object.assign(u, d, { customerId: d.customerId || null }); await S.put("users", u); toast("تم الحفظ");
  });
}

/* ---------- التقارير ---------- */
let RD = 30;
function reportsView() {
  const from = BM.today(-RD + 1), O = S.list("orders"), T = S.list("tickets"), I = S.list("invoices").filter(i => i.date >= from);
  const days = [...Array(RD)].map((_, k) => BM.today(-RD + 1 + k));
  const vol = days.map(d => T.filter(t => (t.status === "done" || t.status === "returned") && (S.get("orders", t.orderId) || {}).date === d && (S.get("orders", t.orderId) || {}).type === "concrete").reduce((s, t) => s + (+t.qty || 0), 0));
  const mx = Math.max(1, ...vol), totVol = vol.reduce((a, b) => a + b, 0);
  const rev = I.reduce((s, i) => s + i.total, 0), col = I.reduce((s, i) => s + (i.paid || 0), 0);
  const byCust = {}; I.forEach(i => byCust[i.customerId] = (byCust[i.customerId] || 0) + i.total);
  const top = Object.entries(byCust).sort((a, b) => b[1] - a[1]).slice(0, 5), tmx = Math.max(1, ...top.map(x => x[1]));
  const st = {}; O.forEach(o => st[o.status] = (st[o.status] || 0) + 1);
  const prodQty = {}; O.filter(o => o.type === "products" && ["delivered", "invoiced", "paid"].includes(o.status) && o.date >= from).forEach(o => o.items.forEach(i => prodQty[i.productId] = (prodQty[i.productId] || 0) + i.qty));
  const K = opsKpis(from);
  const body = `<div class="filters">${sel("rd", [[7, "آخر 7 أيام"], [30, "آخر 30 يومًا"], [90, "آخر 90 يومًا"]], RD, 'data-act-change="rd"')}${can("backup.manage") || can("reports.view") ? `<span class="sp"></span><button class="btn ghost" data-act="csv" data-v="orders">${ic("down", 18)}الطلبات CSV</button><button class="btn ghost" data-act="csv" data-v="invoices">${ic("down", 18)}الفواتير CSV</button><button class="btn ghost" data-act="csv" data-v="tickets">${ic("down", 18)}الحمولات CSV</button>` : ""}</div>
  <div class="kpis"><div class="kpi"><span>الوصول في الموعد (±15 د)</span><b>${K.onTime == null ? "—" : K.onTime + "٪"}</b><small class="mut">${K.measured} صبّة مقاسة</small></div><div class="kpi"><span>متوسط دورة الحمولة</span><b>${K.cycle == null ? "—" : K.cycle + " د"}</b><small class="mut">من التحميل حتى العودة</small></div><div class="kpi"><span>نسبة الإلغاء والرفض</span><b>${K.cancel}٪</b></div><div class="kpi"><span>مركبات تحتاج انتباه</span><b>${S.list("vehicles").filter(v => vehAlerts(v).length).length}</b></div></div>
  <div class="kpis"><div class="kpi"><span>خرسانة مسلّمة (م³)</span><b>${num(totVol, 1)}</b></div><div class="kpi"><span>المفوتر</span><b>${money(rev)}</b></div><div class="kpi"><span>المحصّل</span><b>${money(col)}</b></div><div class="kpi"><span>نسبة التحصيل</span><b>${rev ? Math.round(col / rev * 100) : 0}٪</b></div></div>
  <section class="card"><h2>الخرسانة المسلّمة يوميًا (م³)</h2><div class="vbars">${vol.map((v, k) => `<div class="vb" title="${days[k]}: ${num(v, 1)} م³"><i style="height:${v / mx * 100}%"></i></div>`).join("")}</div><div class="vlab"><span>${fmtDate(days[0])}</span><span>${fmtDate(days[days.length - 1])}</span></div></section>
  <div class="grid2"><section class="card"><h2>أعلى العملاء (مفوتر)</h2>${top.length ? top.map(([id, v]) => `<div class="hb"><span>${esc(cust(id).name)}</span><div class="bar"><i style="width:${v / tmx * 100}%"></i></div><b>${money(v)}</b></div>`).join("") : `<p class="empty">لا توجد بيانات.</p>`}</section>
  <section class="card"><h2>الطلبات حسب الحالة</h2>${Object.entries(st).map(([k, v]) => `<div class="hb"><span>${chip(k)}</span><div class="bar"><i style="width:${v / Math.max(...Object.values(st)) * 100}%;background:${BM.STATUS[k][1]}"></i></div><b>${v}</b></div>`).join("")}</section></div>
  <section class="card"><h2>المنتجات الأسمنتية المسلّمة</h2>${Object.keys(prodQty).length ? Object.entries(prodQty).map(([id, q]) => `<div class="hb"><span>${esc(prod(id).name)}</span><div class="bar"><i style="width:100%"></i></div><b>${num(q, 0)} ${esc(prod(id).unit)}</b></div>`).join("") : `<p class="empty">لا توجد تسليمات في الفترة.</p>`}</section>`;
  return shell("reports", "التقارير", body);
}

/* ---------- الإعدادات ---------- */
function settingsView() {
  const c = co();
  const body = `<form id="sf" class="card form"><h2>بيانات الشركة</h2><div class="g2">${field("اسم الشركة", inp("name", c.name))}${field("العلامة التجارية", inp("brand", c.brand))}${field("رقم واتساب المصنع (دولي)", inp("whatsapp", c.whatsapp, "tel"))}${field("نسبة الضريبة", inp("vatRate", c.vatRate, "number", 'step="0.01"'))}${field("صلاحية عرض السعر (أيام)", inp("quoteDays", c.quoteDays, "number"))}${field("سعة الخلاطة الافتراضية (م³)", inp("mixerDefault", c.mixerDefault, "number", 'step="0.5"'))}${field("الرقم الضريبي للمنشأة (15 رقمًا)", inp("vatNo", c.vatNo, "text", 'inputmode="numeric" dir="ltr" maxlength="15"'))}${field("السجل التجاري", inp("crNo", c.crNo, "text", 'dir="ltr"'))}${field("العنوان الوطني", inp("address", c.address))}${field("الخروج التلقائي بعد عدم النشاط (دقيقة، 0 لإيقافه)", inp("idleMin", c.idleMin ?? 30, "number", 'min="0"'))}${field("تنبيه التأخير بعد (دقيقة)", inp("delayMin", c.delayMin ?? 15, "number", 'min="5"'))}${field("الفاصل المخطط بين الحمولات (دقيقة)", inp("pourGap", c.pourGap ?? 30, "number", 'min="5"'))}</div>
  ${field("المصانع والمحطات — سطر لكل محطة: الاسم | خط العرض, خط الطول", `<textarea name="plants" rows="3" dir="rtl">${esc((c.plants || []).map(p => p.name + (hasLL(p) ? " | " + p.lat + ", " + p.lng : "")).join("\n"))}</textarea>`)}<div class="acts end"><button class="btn pri">حفظ</button></div></form>
  <section class="card"><h2>الربط وقاعدة البيانات</h2>${S.mode === "demo" ? `<p>تعمل البوابة الآن <b>بنسخة تجريبية</b> تحفظ البيانات في هذا المتصفح فقط. للتشغيل الفعلي بحسابات حقيقية وبيانات مشتركة، اربطها بـ Supabase (مجاني) باتباع الملف <code>docs/SETUP.md</code> في المستودع.</p><button class="btn ghost" data-act="reset-demo">إعادة البيانات التجريبية</button>` : `<p>متصل بقاعدة بيانات Supabase.</p>`}</section>`;
  const bk = can("backup.manage") ? `<section class="card"><h2>النسخ الاحتياطي والتصدير</h2><p class="mut">نزّل نسخة كاملة من البيانات بصيغة JSON واحفظها لدى قسم تقنية المعلومات. في التشغيل الفعلي يُفعَّل النسخ اليومي التلقائي من لوحة الخادم أيضًا.</p><div class="acts"><button class="btn pri" data-act="backup-export">${ic("down", 18)}تنزيل نسخة احتياطية</button>${S.mode === "demo" ? `<label class="btn ghost">استعادة نسخة<input type="file" accept="application/json" data-act-file="backup" hidden></label>` : ""}<button class="btn ghost" data-act="csv" data-v="orders">الطلبات CSV</button><button class="btn ghost" data-act="csv" data-v="invoices">الفواتير CSV</button></div></section>` : "";
  return shell("settings", "الإعدادات", body + bk);
}

/* =================== تحسينات مراجعة الخبراء العشرة =================== */
const dayDiff = (a, b) => Math.round((new Date(a + "T00:00") - new Date(b + "T00:00")) / 864e5);
const TBL_AR = { orders: "الطلبات", tickets: "الحمولات", invoices: "الفواتير", payments: "الدفعات", customers: "العملاء", projects: "المشاريع", catalog: "المنتجات", vehicles: "الأسطول", users: "المستخدمين", settings: "الإعدادات", samples: "عينات الجودة", maintenance: "الصيانة", stocklog: "حركة المخزون", session: "الجلسة", backup: "النسخ الاحتياطي", consent: "موافقة الموقع" };
const ACT_AR = { create: "إضافة", update: "تعديل", delete: "حذف", login: "دخول", logout: "خروج", timeout: "خروج تلقائي", export: "تصدير", import: "استيراد", accept: "موافقة" };

/* ---------- ١) سجل التدقيق (أمن المعلومات) ---------- */
const _put = S.put.bind(S), _del = S.del.bind(S);
function audLabel(t, o) { o = o || {}; return o.no || o.name || o.code || (t === "settings" ? o.id : "") || o.id || ""; }
async function logAudit(action, table, obj, note) {
  if (!me) return;
  const e = { id: BM.uid("a"), at: BM.now(), by: me.id, byName: me.name, role: me.role, action, table, ref: (obj || {}).id || "", label: audLabel(table, obj), note: note || (obj && (table === "orders" || table === "tickets") ? (BM.STATUS[obj.status] || [obj.status])[0] || "" : "") };
  try { await _put("audit", e); } catch (_) {}
  if (S.mode === "demo") { const a = S.cache.audit || []; if (a.length > 3000) { a.splice(0, a.length - 3000); S.save(); } }
}
S.put = async (t, obj) => { const isNew = !S.get(t, obj.id); const r = await _put(t, obj); if (t !== "audit") logAudit(isNew ? "create" : "update", t, obj); return r; };
S.del = async (t, id) => { const prev = S.get(t, id); await _del(t, id); logAudit("delete", t, prev || { id }); };

let AF = { q: "", t: "", u: "" };
function auditView() {
  let L = S.list("audit").slice().reverse();
  if (AF.t) L = L.filter(a => a.table === AF.t);
  if (AF.u) L = L.filter(a => a.by === AF.u);
  if (AF.q) { const q = AF.q.toLowerCase(); L = L.filter(a => [a.label, a.byName, a.note, a.ref].join(" ").toLowerCase().includes(q)); }
  const users = [...new Map(S.list("audit").map(a => [a.by, a.byName])).entries()];
  const body = `<div class="filters"><input type="search" placeholder="بحث برقم أو اسم" value="${esc(AF.q)}" data-af="q">${sel("at", [["", "كل الأقسام"], ...Object.entries(TBL_AR)], AF.t, 'data-af="t"')}${sel("au", [["", "كل المستخدمين"], ...users], AF.u, 'data-af="u"')}${can("backup.manage") ? `<button class="btn ghost" data-act="csv" data-v="audit">${ic("down", 18)}CSV</button>` : ""}</div>
  <div class="card flush"><div class="scroll"><table class="tbl"><thead><tr><th>الوقت</th><th>المستخدم</th><th>الإجراء</th><th>القسم</th><th>السجل</th><th>ملاحظة</th></tr></thead><tbody>${L.slice(0, 400).map(a => `<tr><td class="nw">${new Date(a.at).toLocaleString("ar-SA-u-ca-gregory-nu-latn", { dateStyle: "short", timeStyle: "short" })}</td><td>${esc(a.byName)}<small>${esc(BM.ROLES[a.role] || "")}</small></td><td><span class="chip" style="--c:${a.action === "delete" ? "#D70015" : a.action === "create" ? "#1F8F4E" : "#0071E3"}">${esc(ACT_AR[a.action] || a.action)}</span></td><td>${esc(TBL_AR[a.table] || a.table)}</td><td dir="auto"><b>${esc(a.label)}</b></td><td>${esc(a.note || "")}</td></tr>`).join("") || `<tr><td colspan="6" class="empty">لا توجد سجلات.</td></tr>`}</tbody></table></div></div>
  <p class="mut sm">السجل يُضاف تلقائيًا مع كل إضافة أو تعديل أو حذف أو دخول، ولا يمكن تعديله. يعرض آخر 400 عملية.</p>`;
  return shell("audit", "سجل التدقيق", body);
}

/* ---------- ٢) مهلة الخمول (أمن المعلومات) ---------- */
let lastAct = Date.now();
["click", "keydown", "touchstart", "scroll"].forEach(ev => addEventListener(ev, () => { lastAct = Date.now(); }, { passive: true }));
setInterval(async () => {
  if (!me || me.role === "driver" || WATCH_T) return;
  const mins = +(co().idleMin || 30); if (!mins) return;
  if (Date.now() - lastAct > mins * 60000) { await logAudit("timeout", "session", { id: me.id, name: me.name }); stopShare(); await S.signOut(); me = null; sessionStorage.removeItem("bm-me"); location.hash = ""; render(); toast("تم تسجيل خروجك لعدم النشاط"); }
}, 30000);

/* ---------- ٣) موافقة السائق على مشاركة الموقع (حماية البيانات الشخصية) ---------- */
const consentKey = () => "bm-consent-" + (me && me.id);
const startShareRaw = startShare;
startShare = function (t) {
  let ok = false; try { ok = !!localStorage.getItem(consentKey()); } catch (_) {}
  if (ok) return startShareRaw(t);
  modal("مشاركة موقعك أثناء التوصيل", `<p>لعرض مكان الشاحنة ووقت وصولها، يشارك التطبيق موقع جوالك:</p><ul class="bul"><li>فقط من لحظة <b>الانطلاق</b> حتى <b>الوصول للموقع</b>.</li><li>يراه فريق التشغيل في المصنع، وعميل هذا الطلب فقط.</li><li>لا يُجمع موقعك خارج الرحلات، ويمكنك إيقاف المشاركة في أي وقت.</li></ul><p class="mut sm">تُعالج البيانات وفق نظام حماية البيانات الشخصية في المملكة.</p>`, async () => {
    try { localStorage.setItem(consentKey(), BM.now()); } catch (_) {}
    await logAudit("accept", "consent", { id: me.id, name: me.name }, "موافقة على مشاركة الموقع أثناء الرحلات");
    startShareRaw(t); toast("تم تفعيل مشاركة الموقع");
  }, "أوافق وأبدأ المشاركة");
};

/* ---------- ٤) الفاتورة الضريبية وفق متطلبات هيئة الزكاة (المرحلة الأولى: رمز QR) ---------- */
function zatcaTLV(fields) {
  const enc = new TextEncoder(); let bin = "";
  fields.forEach((v, i) => { const b = enc.encode(String(v)); bin += String.fromCharCode(i + 1, b.length); b.forEach(x => bin += String.fromCharCode(x)); });
  return btoa(bin);
}
function qrSvg(text, cell) {
  if (!window.qrcode) return "";
  const q = qrcode(0, "M"); q.addData(text); q.make(); return q.createSvgTag({ cellSize: cell || 3, margin: 0, scalable: true });
}
printInvoice = function (id) {
  const i = S.get("invoices", id), c = cust(i.customerId), k = co(), b2b = !!(c.vat || "").trim();
  const at = i.issuedAt || (i.date + "T08:00:00Z"), rate = k.vatRate ?? .15;
  const qr = qrSvg(zatcaTLV([k.name || "", k.vatNo || "", at, (+i.total).toFixed(2), (+i.vat).toFixed(2)]), 3);
  printDoc(docHead(b2b ? "فاتورة ضريبية" : "فاتورة ضريبية مبسطة", i.no) + `
  <div class="zg"><dl class="dl two">
    <dt>البائع</dt><dd>${esc(k.name || "")}</dd><dt>الرقم الضريبي للبائع</dt><dd>${k.vatNo ? `<bdi>${esc(k.vatNo)}</bdi>` : "— (أدخله من الإعدادات)"}</dd>
    <dt>السجل التجاري</dt><dd><bdi>${esc(k.crNo || "—")}</bdi></dd><dt>العنوان</dt><dd>${esc(k.address || "—")}</dd>
    <dt>المشتري</dt><dd>${esc(c.name)}</dd><dt>الرقم الضريبي للمشتري</dt><dd><bdi>${esc(c.vat || "—")}</bdi></dd>
    <dt>تاريخ ووقت الإصدار</dt><dd><bdi>${new Date(at).toLocaleString("en-GB", { dateStyle: "short", timeStyle: "short" })}</bdi></dd><dt>تاريخ الاستحقاق</dt><dd>${fmtDate(i.due)}</dd>
  </dl><div class="zqr">${qr}<small>رمز الفاتورة</small></div></div>
  <table class="tbl sm"><thead><tr><th>البند</th><th class="n">الكمية</th><th class="n">سعر الوحدة</th><th class="n">قبل الضريبة</th><th class="n">الضريبة ${Math.round(rate * 100)}٪</th><th class="n">شامل الضريبة</th></tr></thead><tbody>${i.lines.map(l => { const n = l.qty * l.price; return `<tr><td>${esc(l.name)}</td><td class="n">${num(l.qty, 1)} ${esc(l.unit)}</td><td class="n">${num(l.price)}</td><td class="n">${num(n)}</td><td class="n">${num(n * rate)}</td><td class="n">${num(n * (1 + rate))}</td></tr>`; }).join("")}</tbody></table>
  <div class="tot"><span>الإجمالي قبل الضريبة</span><b>${money(i.subtotal)}</b><span>ضريبة القيمة المضافة</span><b>${money(i.vat)}</b><span class="big">الإجمالي شامل الضريبة</span><b class="big">${money(i.total)}</b><span>المدفوع</span><b>${money(i.paid || 0)}</b><span>المتبقي</span><b>${money(i.total - (i.paid || 0))}</b></div>
  <p class="mut sm">رمز QR مشفّر بصيغة هيئة الزكاة والضريبة والجمارك (اسم البائع، الرقم الضريبي، الوقت، الإجمالي، الضريبة). الربط بمنصة «فاتورة» للمرحلة الثانية يتم بعقد مستقل.</p>`);
};

/* ---------- ٥) كشف الحساب وأعمار الديون (المبيعات والائتمان) ---------- */
function aging(cid) {
  const b = [0, 0, 0, 0, 0]; const td = BM.today();
  S.list("invoices").filter(i => i.customerId === cid).forEach(i => { const r = i.total - (i.paid || 0); if (r < 0.01) return; const late = dayDiff(td, i.due); b[late <= 0 ? 0 : late <= 30 ? 1 : late <= 60 ? 2 : late <= 90 ? 3 : 4] += r; });
  return b;
}
function printStatement(cid) {
  const c = cust(cid), rows = [];
  S.list("invoices").filter(i => i.customerId === cid).forEach(i => rows.push({ d: i.date, t: "فاتورة " + i.no, dr: i.total, cr: 0 }));
  S.list("payments").filter(p => p.customerId === cid).forEach(p => rows.push({ d: p.date, t: "دفعة — " + p.method + (p.ref ? " · " + p.ref : ""), dr: 0, cr: p.amount }));
  rows.sort((a, b) => a.d.localeCompare(b.d)); let bal = 0;
  const ag = aging(cid);
  printDoc(docHead("كشف حساب", c.name) + `<dl class="dl two"><dt>العميل</dt><dd>${esc(c.name)}</dd><dt>نوع التعامل</dt><dd>${c.terms === "cash" ? "نقدي" : "آجل"}</dd><dt>الحد الائتماني</dt><dd>${money(c.creditLimit || 0)}</dd><dt>تاريخ الكشف</dt><dd>${fmtDate(BM.today())}</dd></dl>
  <table class="tbl sm"><thead><tr><th>التاريخ</th><th>البيان</th><th class="n">مدين</th><th class="n">دائن</th><th class="n">الرصيد</th></tr></thead><tbody>${rows.map(r => { bal += r.dr - r.cr; return `<tr><td>${fmtDate(r.d)}</td><td>${esc(r.t)}</td><td class="n">${r.dr ? num(r.dr) : ""}</td><td class="n">${r.cr ? num(r.cr) : ""}</td><td class="n"><b>${num(bal)}</b></td></tr>`; }).join("") || `<tr><td colspan="5" class="empty">لا توجد حركات.</td></tr>`}</tbody></table>
  <table class="tbl sm"><thead><tr><th>غير مستحق</th><th>متأخر 1–30</th><th>31–60</th><th>61–90</th><th>أكثر من 90</th></tr></thead><tbody><tr>${ag.map(x => `<td class="n">${num(x)}</td>`).join("")}</tr></tbody></table>
  <div class="tot"><span class="big">الرصيد المستحق</span><b class="big">${money(bal)}</b></div>`);
}

/* ---------- ٦) شهادة الجودة والاختبارات المستحقة (الجودة والمختبر) ---------- */
function printQualityCert(orderId) {
  const o = S.get("orders", orderId), smp = S.list("samples").filter(s => s.orderId === orderId);
  const ok = smp.filter(s => s.r28 != null), pass = ok.every(s => s.r28 >= s.fc);
  printDoc(docHead("شهادة جودة خرسانة", o.no) + `<dl class="dl two"><dt>العميل</dt><dd>${esc(cust(o.customerId).name)}</dd><dt>المشروع</dt><dd>${esc(proj(o.projectId).name)}</dd><dt>العنصر</dt><dd>${esc(o.element || "—")}</dd><dt>الدرجة</dt><dd>${esc(mainProduct(o))}</dd><dt>تاريخ الصب</dt><dd>${fmtDate(o.date)}</dd><dt>المحطة</dt><dd>${esc(plant(o.plantId).name)}</dd></dl>
  <table class="tbl sm"><thead><tr><th>السند</th><th>المكعبات</th><th class="n">المطلوب MPa</th><th class="n">٧ أيام</th><th class="n">٢٨ يوم</th><th>النتيجة</th></tr></thead><tbody>${smp.map(s => `<tr><td>${esc((S.get("tickets", s.ticketId) || {}).no || "—")}</td><td>${esc(s.cubes)}</td><td class="n">${esc(s.fc)}</td><td class="n">${s.r7 ?? "—"}</td><td class="n">${s.r28 ?? "—"}</td><td>${s.r28 == null ? "قيد الاختبار" : s.r28 >= s.fc ? "مطابقة" : "غير مطابقة"}</td></tr>`).join("")}</tbody></table>
  <p><b>${ok.length && ok.length === smp.length ? (pass ? "النتيجة: الخرسانة مطابقة للمقاومة المطلوبة." : "النتيجة: توجد عينات غير مطابقة — يُرجع لقسم الجودة.") : "شهادة مبدئية: بعض العينات ما زالت قيد الاختبار."}</b></p>
  <div class="sigs"><div>مهندس الجودة</div><div>الختم</div></div>`);
}
function testsDue() {
  const td = BM.today(), out = [];
  S.list("samples").forEach(s => { if (s.r7 == null && dayDiff(td, s.cast) >= 7) out.push([s, 7]); else if (s.r28 == null && dayDiff(td, s.cast) >= 28) out.push([s, 28]); });
  return out;
}

/* ---------- ٧) الأسطول: الوثائق والصيانة (مدير الأسطول) ---------- */
const DOCS = [["istimaraExp", "الاستمارة"], ["insuranceExp", "التأمين"], ["inspectionExp", "الفحص الدوري"]];
function vehAlerts(v) {
  const td = BM.today(), A = [];
  DOCS.forEach(([k, n]) => { if (!v[k]) return; const d = dayDiff(v[k], td); if (d < 0) A.push([n + " منتهي منذ " + (-d) + " يوم", "bad"]); else if (d <= 30) A.push([n + " ينتهي خلال " + d + " يوم", "warn"]); });
  if (v.nextServiceKm && v.odometer && v.odometer >= v.nextServiceKm - 500) A.push([v.odometer >= v.nextServiceKm ? "تجاوز موعد الصيانة (" + num(v.odometer - v.nextServiceKm, 0) + " كم)" : "الصيانة خلال " + num(v.nextServiceKm - v.odometer, 0) + " كم", v.odometer >= v.nextServiceKm ? "bad" : "warn"]);
  return A;
}
fleetView = function () {
  const V = S.list("vehicles"), M = S.list("maintenance"), mc = M.filter(m => m.date >= BM.today(-30)).reduce((s, m) => s + (+m.cost || 0), 0);
  const alerts = V.flatMap(v => vehAlerts(v).map(a => [v, a]));
  const body = `<div class="kpis"><div class="kpi"><span>في الخدمة</span><b>${V.filter(v => v.status === "active").length} / ${V.length}</b></div><div class="kpi"><span>تنبيهات وثائق وصيانة</span><b style="color:${alerts.length ? "#D70015" : "inherit"}">${alerts.length}</b></div><div class="kpi"><span>تكلفة الصيانة (30 يوم)</span><b>${money(mc)}</b></div></div>
  ${alerts.length ? `<section class="card"><h2>تنبيهات</h2><ul class="rows">${alerts.map(([v, a]) => `<li><span><b>${esc(v.code)}</b><small>${esc(BM.VEHICLES[v.type])}</small></span><span class="tag ${a[1] === "bad" ? "off" : ""}">${esc(a[0])}</span></li>`).join("")}</ul></section>` : ""}
  <div class="card flush"><div class="scroll"><table class="tbl"><thead><tr><th>المركبة</th><th>السائق</th><th>الوثائق</th><th>العداد والصيانة</th><th>الحالة</th><th></th></tr></thead><tbody>${V.map(v => `<tr><td class="nw"><b>${esc(v.code)}</b><small>${esc(BM.VEHICLES[v.type])}${v.capacity ? " · " + esc(v.capacity) + " م³" : ""}${v.plate ? " · " + esc(v.plate) : ""}</small></td><td>${esc(user(v.driverId).name)}</td><td class="docs">${DOCS.map(([k, n]) => { const d = v[k] ? dayDiff(v[k], BM.today()) : null; return `<span class="${d != null && d < 0 ? "bad" : d != null && d <= 30 ? "warnc" : ""}">${n}: ${v[k] ? fmtDate(v[k]) : "—"}</span>`; }).join("")}</td><td class="nw">${v.odometer ? num(v.odometer, 0) + " كم" : "—"}<small class="${v.nextServiceKm && v.odometer >= v.nextServiceKm ? "bad" : ""}">الصيانة عند ${v.nextServiceKm ? num(v.nextServiceKm, 0) : "—"}</small></td><td>${v.status === "active" ? `<span class="chip" style="--c:#1F8F4E">في الخدمة</span>` : `<span class="chip" style="--c:#D70015">صيانة</span>`}</td><td class="nw"><button class="btn ghost sm" data-act="mt-log" data-id="${v.id}">${ic("wrench", 16)}الصيانة</button> <button class="btn ghost sm" data-act="v-edit" data-id="${v.id}">تعديل</button></td></tr>`).join("")}</tbody></table></div></div>`;
  return shell("fleet", "الأسطول والصيانة", body, `<button class="btn pri" data-act="v-new">${ic("plus", 18)}مركبة</button>`);
};
vehicleModal = function (v) {
  const isNew = !v; v = v || { id: BM.uid("v"), code: "BM-", type: "mixer", capacity: 10, plate: "", driverId: null, status: "active" };
  modal(isNew ? "مركبة جديدة" : "تعديل المركبة", `<div class="g2">${field("الكود", inp("code", v.code, "text", "required"))}${field("النوع", sel("type", Object.entries(BM.VEHICLES), v.type))}${field("السعة (م³)", inp("capacity", v.capacity, "number", 'step="0.5"'))}${field("اللوحة", inp("plate", v.plate))}${field("السائق", sel("driverId", [["", "بدون"], ...S.list("users").filter(u => u.role === "driver").map(u => [u.id, u.name])], v.driverId))}${field("الحالة", sel("status", [["active", "في الخدمة"], ["maintenance", "صيانة"]], v.status))}
  ${DOCS.map(([k, n]) => field("انتهاء " + n, inp(k, v[k] || "", "date"))).join("")}${field("قراءة العداد (كم)", inp("odometer", v.odometer || "", "number"))}${field("الصيانة القادمة عند (كم)", inp("nextServiceKm", v.nextServiceKm || "", "number"))}</div>`, async d => {
    Object.assign(v, d, { capacity: +d.capacity || 0, driverId: d.driverId || null, odometer: d.odometer === "" ? null : +d.odometer, nextServiceKm: d.nextServiceKm === "" ? null : +d.nextServiceKm }); await S.put("vehicles", v); toast("تم الحفظ");
  });
};
function maintModal(vid) {
  const v = S.get("vehicles", vid), L = S.list("maintenance").filter(m => m.vehicleId === vid).sort((a, b) => b.date.localeCompare(a.date));
  modal("سجل الصيانة — " + v.code, `${L.length ? `<table class="tbl sm"><thead><tr><th>التاريخ</th><th>النوع</th><th>الوصف</th><th class="n">العداد</th><th class="n">التكلفة</th></tr></thead><tbody>${L.map(m => `<tr><td class="nw">${fmtDate(m.date)}</td><td>${esc(m.kind)}</td><td>${esc(m.desc)}</td><td class="n">${m.odometer ? num(m.odometer, 0) : "—"}</td><td class="n">${num(m.cost || 0)}</td></tr>`).join("")}</tbody></table>` : `<p class="empty">لا توجد سجلات صيانة.</p>`}
  <h3 class="sub3">إضافة سجل</h3><div class="g2">${field("التاريخ", inp("date", BM.today(), "date"))}${field("النوع", sel("kind", [["صيانة دورية", "صيانة دورية"], ["إصلاح", "إصلاح"], ["إطارات", "إطارات"], ["فحص", "فحص"]], "صيانة دورية"))}${field("قراءة العداد (كم)", inp("odometer", v.odometer || "", "number"))}${field("التكلفة (ر.س)", inp("cost", "", "number", 'step="0.01"'))}</div>${field("الوصف", inp("desc", "", "text", "required"))}${field("الصيانة القادمة عند (كم) — اختياري", inp("next", "", "number"))}`, async d => {
    if (!d.desc.trim()) throw new Error("اكتب وصف العمل");
    await S.put("maintenance", { id: BM.uid("m"), vehicleId: vid, date: d.date, kind: d.kind, desc: d.desc, cost: +d.cost || 0, odometer: d.odometer === "" ? null : +d.odometer, by: me.id });
    if (d.odometer !== "" && +d.odometer > (v.odometer || 0)) v.odometer = +d.odometer;
    if (d.next) v.nextServiceKm = +d.next;
    await S.put("vehicles", v); toast("تمت إضافة سجل الصيانة");
  }, "إضافة");
}

/* ---------- ٨) المخزون والإنتاج (مدير المنتجات الأسمنتية) ---------- */
const lowStock = () => S.list("catalog").filter(p => p.active && p.stock != null && p.minStock != null && p.stock <= p.minStock);
catalogView = function () {
  const C = S.list("catalog"), low = lowStock();
  const body = (low.length ? `<section class="card"><h2>مخزون منخفض</h2><ul class="rows">${low.map(p => `<li><span><b>${esc(p.name)}</b><small>الحد الأدنى ${num(p.minStock, 0)} ${esc(p.unit)}</small></span><span class="tag off">${num(p.stock, 0)} ${esc(p.unit)}</span></li>`).join("")}</ul></section>` : "") +
    Object.entries(BM.CATS).map(([k, v]) => { const L = C.filter(p => p.cat === k); if (!L.length) return ""; const st = k !== "concrete" && k !== "service";
      return `<section class="card flush"><h2 class="pad">${esc(v)}</h2><div class="scroll"><table class="tbl"><thead><tr><th>المنتج</th><th>الوحدة</th><th class="n">السعر (ر.س)</th>${st ? `<th class="n">المخزون</th><th class="n">الحد الأدنى</th>` : ""}<th></th></tr></thead><tbody>${L.map(p => `<tr><td><b>${esc(p.name)}</b>${p.active ? "" : "<small>غير متاح</small>"}</td><td>${esc(p.unit)}</td><td class="n">${num(p.price)}</td>${st ? `<td class="n ${p.stock != null && p.minStock != null && p.stock <= p.minStock ? "bad" : ""}">${p.stock != null ? num(p.stock, 0) : "—"}</td><td class="n">${p.minStock != null ? num(p.minStock, 0) : "—"}</td>` : ""}<td class="nw">${st && p.stock != null ? `<button class="btn ghost sm" data-act="prod-in" data-id="${p.id}">+ إنتاج</button><button class="btn ghost sm" data-act="stock-log" data-id="${p.id}">الحركة</button>` : ""}<button class="btn ghost sm" data-act="pr-edit" data-id="${p.id}">تعديل</button></td></tr>`).join("")}</tbody></table></div></section>`; }).join("") +
    `<p class="mut sm">${S.mode === "demo" ? "الأسعار في النسخة التجريبية افتراضية للتجربة فقط." : ""}</p>`;
  return shell("catalog", "المنتجات والأسعار والمخزون", body, `<button class="btn pri" data-act="pr-new">${ic("plus", 18)}منتج</button>`);
};
productModal = function (p) {
  const isNew = !p; p = p || { id: BM.uid("pr"), cat: "block", name: "", unit: "حبة", price: 0, stock: 0, minStock: 0, active: true };
  modal(isNew ? "منتج جديد" : "تعديل المنتج", `<div class="g2">${field("الاسم", inp("name", p.name, "text", "required"))}${field("الفئة", sel("cat", Object.entries(BM.CATS), p.cat))}${field("الوحدة", inp("unit", p.unit))}${field("السعر", inp("price", p.price, "number", 'step="0.01"'))}${field("المخزون (فارغ لغير المخزّن)", inp("stock", p.stock ?? "", "number"))}${field("الحد الأدنى للتنبيه", inp("minStock", p.minStock ?? "", "number"))}${p.cat === "concrete" ? field("المقاومة المطلوبة MPa", inp("fc", p.fc || "", "number")) : ""}</div><label class="chk"><input type="checkbox" name="active" ${p.active ? "checked" : ""}> متاح للطلب</label>`, async d => {
    const before = p.stock; Object.assign(p, d, { price: +d.price || 0, stock: d.stock === "" ? null : +d.stock, minStock: d.minStock === "" ? null : +d.minStock, fc: d.fc ? +d.fc : p.fc }); await S.put("catalog", p);
    if (!isNew && before != null && p.stock != null && p.stock !== before) await S.put("stocklog", { id: BM.uid("sl"), productId: p.id, date: BM.today(), qty: p.stock - before, kind: "تسوية جرد", note: "تعديل يدوي", by: me.id });
    toast("تم الحفظ");
  });
};
function productionModal(pid) {
  const p = S.get("catalog", pid);
  modal("إدخال إنتاج — " + p.name, `<p class="mut">الرصيد الحالي: ${num(p.stock, 0)} ${esc(p.unit)}</p><div class="g2">${field("الكمية المنتجة", inp("qty", "", "number", 'min="1" required'))}${field("التاريخ", inp("date", BM.today(), "date"))}</div>${field("ملاحظة (الوردية، الخط…)", inp("note", ""))}`, async d => {
    const q = +d.qty; if (!(q > 0)) throw new Error("أدخل كمية صحيحة");
    p.stock = (p.stock || 0) + q; await S.put("catalog", p);
    await S.put("stocklog", { id: BM.uid("sl"), productId: p.id, date: d.date, qty: q, kind: "إنتاج", note: d.note, by: me.id }); toast("تمت إضافة " + num(q, 0) + " " + p.unit);
  }, "إضافة للمخزون");
}
function stockLogModal(pid) {
  const p = S.get("catalog", pid), L = S.list("stocklog").filter(x => x.productId === pid).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 60);
  modal("حركة المخزون — " + p.name, L.length ? `<table class="tbl sm"><thead><tr><th>التاريخ</th><th>النوع</th><th class="n">الكمية</th><th>ملاحظة</th><th>بواسطة</th></tr></thead><tbody>${L.map(x => `<tr><td class="nw">${fmtDate(x.date)}</td><td>${esc(x.kind)}</td><td class="n ${x.qty < 0 ? "bad" : ""}" dir="ltr">${x.qty > 0 ? "+" : ""}${num(x.qty, 0)}</td><td>${esc(x.note || "")}</td><td>${esc(user(x.by).name)}</td></tr>`).join("")}</tbody></table>` : `<p class="empty">لا توجد حركات.</p>`);
}

/* ---------- ٩) تجربة العميل: تكرار الطلب وآخر التحديثات ---------- */
function reorder(id) {
  const o = S.get("orders", id), conc = o.items.find(i => prod(i.productId).cat === "concrete");
  NO = { type: o.type, customerId: o.customerId, projectId: o.projectId, grade: conc ? conc.productId : "c30", qty: conc ? conc.qty : "", element: o.element || "", slump: o.slump || "120", pump: !!o.pump, date: BM.today(1), time: o.time || "07:00", plantId: o.plantId, notes: o.notes || "",
    lines: o.type === "products" ? o.items.filter(i => prod(i.productId).cat !== "service").map(i => ({ productId: i.productId, qty: i.qty })) : [{ productId: "blk20", qty: "" }] };
  location.hash = "#/new"; setTimeout(() => toast("تم نسخ الطلب — راجع التاريخ والكمية ثم أرسل"), 50);
}
function updatesFeed(L, n) {
  const ev = []; L.forEach(o => (o.history || []).forEach(h => ev.push([o, h])));
  return ev.sort((a, b) => b[1].at.localeCompare(a[1].at)).slice(0, n || 6);
}

/* ---------- ١٠) الإدارة: مؤشرات الأداء والتصدير والنسخ الاحتياطي ---------- */
const tmin = s => { if (!s) return null; const [h, m] = s.split(":").map(Number); return h * 60 + m; };
function opsKpis(from) {
  const O = S.list("orders").filter(o => o.type === "concrete" && o.date >= from && o.date <= BM.today());
  let onTime = 0, measured = 0; const cyc = [];
  O.forEach(o => { const T = ordTickets(o.id).filter(t => t.times && t.times.arrived).sort((a, b) => a.times.arrived.localeCompare(b.times.arrived)); if (T.length && o.time) { measured++; if (tmin(T[0].times.arrived) - tmin(o.time) <= 15) onTime++; } });
  S.list("tickets").forEach(t => { const o = S.get("orders", t.orderId); if (!o || o.date < from || !t.times) return; const a = tmin(t.times.loading), b = tmin(t.times.returned || t.times.done); if (a != null && b != null && b > a) cyc.push(b - a); });
  const all = S.list("orders").filter(o => o.date >= from), canc = all.filter(o => ["cancelled", "rejected"].includes(o.status)).length;
  return { onTime: measured ? Math.round(onTime / measured * 100) : null, measured, cycle: cyc.length ? Math.round(cyc.reduce((a, b) => a + b, 0) / cyc.length) : null, cancel: all.length ? Math.round(canc / all.length * 100) : 0 };
}
function download(name, text, type) { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([text], { type: type || "text/plain" })); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500); }
function toCSV(rows) { return "﻿" + rows.map(r => r.map(v => { const s = String(v ?? ""); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }).join(",")).join("\n"); }
function exportCSV(kind) {
  let rows;
  if (kind === "orders") rows = [["رقم الطلب", "النوع", "العميل", "المشروع", "المنتج", "التاريخ", "الوقت", "الحالة", "الإجمالي"], ...S.list("orders").map(o => [o.no, o.type === "concrete" ? "خرسانة" : "منتجات", cust(o.customerId).name, proj(o.projectId).name, mainProduct(o), o.date, o.time, BM.STATUS[o.status][0], totals(o).priced ? totals(o).total.toFixed(2) : ""])];
  if (kind === "invoices") rows = [["الفاتورة", "العميل", "التاريخ", "الاستحقاق", "قبل الضريبة", "الضريبة", "الإجمالي", "المدفوع", "المتبقي"], ...S.list("invoices").map(i => [i.no, cust(i.customerId).name, i.date, i.due, i.subtotal, i.vat, i.total, i.paid || 0, (i.total - (i.paid || 0)).toFixed(2)])];
  if (kind === "tickets") rows = [["السند", "الطلب", "المركبة", "السائق", "الكمية", "الحالة", "تحميل", "انطلاق", "وصول", "انتهاء", "عودة", "المستلم"], ...S.list("tickets").map(t => [t.no, (S.get("orders", t.orderId) || {}).no, veh(t.vehicleId).code, user(t.driverId).name, t.qty, t.status, ...["loading", "departed", "arrived", "done", "returned"].map(k => (t.times || {})[k] || ""), t.receiver || ""])];
  if (kind === "audit") rows = [["الوقت", "المستخدم", "الدور", "الإجراء", "القسم", "السجل", "ملاحظة"], ...S.list("audit").map(a => [a.at, a.byName, BM.ROLES[a.role] || "", ACT_AR[a.action] || a.action, TBL_AR[a.table] || a.table, a.label, a.note || ""])];
  download("betomix-" + kind + "-" + BM.today() + ".csv", toCSV(rows), "text/csv;charset=utf-8"); logAudit("export", "backup", { id: kind, name: kind }, "تصدير CSV");
}
function exportBackup() {
  const data = { app: "betomix-portal", version: 3, exportedAt: BM.now(), by: me.name, tables: {} };
  BM.TABLES.forEach(t => data.tables[t] = S.list(t));
  download("betomix-backup-" + BM.today() + ".json", JSON.stringify(data, null, 1), "application/json"); logAudit("export", "backup", { id: "all", name: "نسخة كاملة" });
}
function importBackup(file) {
  const r = new FileReader();
  r.onload = async () => { try { const d = JSON.parse(r.result); if (d.app !== "betomix-portal" || !d.tables) throw new Error("ملف غير صالح");
    modal("استعادة نسخة احتياطية", `<p>سيتم استبدال كل البيانات في هذا المتصفح بنسخة <b>${esc(new Date(d.exportedAt).toLocaleString("ar-SA-u-ca-gregory-nu-latn"))}</b>. هل تريد المتابعة؟</p>`, async () => { BM.TABLES.forEach(t => S.cache[t] = d.tables[t] || []); S.migrate(); S.save(); await logAudit("import", "backup", { id: "all", name: "استعادة نسخة" }); toast("تمت الاستعادة"); }, "استعادة");
  } catch (e) { toast(e.message || "تعذر قراءة الملف", true); } };
  r.readAsText(file);
}

/* ---------- مخطط الأسطول الزمني (مدير العمليات) ---------- */
function ganttHTML(dateStr) {
  const H0 = 5 * 60, H1 = 20 * 60, span = H1 - H0, pct = m => Math.max(0, Math.min(100, (m - H0) / span * 100));
  const now = new Date(), nm = now.getHours() * 60 + now.getMinutes();
  const nowMark = dateStr === BM.today() && nm > H0 && nm < H1 ? `<em class="now" style="inset-inline-start:${pct(nm)}%"></em>` : "";
  const V = S.list("vehicles").filter(v => v.type === "mixer" || v.type === "flatbed" || v.type === "tipper");
  const rows = V.map(v => {
    const T = S.list("tickets").filter(t => t.vehicleId === v.id && (S.get("orders", t.orderId) || {}).date === dateStr)
      .sort((a, b) => (tmin((a.times || {}).loading) ?? 9999) - (tmin((b.times || {}).loading) ?? 9999));
    let lastEnd = 0;
    const blocks = T.map((t, k) => { const o = S.get("orders", t.orderId), tm = t.times || {};
      const st = tmin(tm.loading) ?? Math.max((tmin(o.time) ?? 420) - 30 + k * 75, lastEnd + 5), en = tmin(tm.returned) ?? (tmin(tm.done) != null ? tmin(tm.done) + 30 : st + 110); lastEnd = Math.max(lastEnd, en);
      const live = ACTIVE.includes(t.status), dn = t.status === "done" || t.status === "returned";
      return `<a href="#/order/${o.id}" class="gb ${dn ? "dn" : live ? "lv" : ""}" style="inset-inline-start:${pct(st)}%;width:${Math.max(2.5, pct(en) - pct(st))}%" title="${esc(t.no + " · " + proj(o.projectId).name + " · " + num(t.qty, 1))}">${esc(t.no.replace("DT-", ""))}</a>`; }).join("");
    return `<div class="gr"><span class="gl"><b>${esc(v.code)}</b><small>${v.status !== "active" ? "صيانة" : T.length + " حمولة"}</small></span><div class="gt ${v.status !== "active" ? "off" : ""}">${blocks}${nowMark}</div></div>`; }).join("");
  const ticks = [6, 8, 10, 12, 14, 16, 18].map(h => `<i style="inset-inline-start:${pct(h * 60)}%">${h}:00</i>`).join("");
  return `<div class="gantt"><div class="gr gh"><span class="gl"></span><div class="gt ticks">${ticks}${nowMark}</div></div>${rows}</div><p class="mut sm">الأوقات الفعلية من السائقين، وغير المنفذة تقديرية حسب وقت الصبّة. <span class="lg dn"></span> منتهية <span class="lg lv"></span> جارية <span class="lg"></span> مسندة</p>`;
}

/* ---------- تنبيهات لوحة التحكم (مجمّعة لكل دور) ---------- */
function staffAlerts() {
  const A = [];
  if (can("exec.view") || can("orders.schedule")) delayedTickets().forEach(([t, d]) => A.push([d.level, veh(t.vehicleId).code + " — " + d.why + " (+" + d.min + " د)", can("exec.view") ? "#/exec" : "#/order/" + t.orderId]));
  if (can("fleet.manage")) S.list("vehicles").forEach(v => vehAlerts(v).forEach(a => A.push([a[1], v.code + " — " + a[0], "#/fleet"])));
  if (can("catalog.manage")) lowStock().forEach(p => A.push(["warn", "مخزون منخفض: " + p.name + " (" + num(p.stock, 0) + " " + p.unit + ")", "#/catalog"]));
  if (can("qc.record")) { testsDue().forEach(([s, d]) => A.push(["warn", "اختبار " + d + " يوم مستحق — " + ((S.get("orders", s.orderId) || {}).no || ""), "#/qc"])); S.list("samples").filter(s => s.r28 != null && s.r28 < s.fc).forEach(s => A.push(["bad", "عينة غير مطابقة — " + ((S.get("orders", s.orderId) || {}).no || ""), "#/order/" + s.orderId])); }
  if (can("invoices.manage")) { const late = S.list("invoices").filter(i => i.total - (i.paid || 0) > 0.01 && i.due < BM.today()); if (late.length) A.push(["bad", late.length + " فاتورة متأخرة السداد بإجمالي " + money(late.reduce((s, i) => s + i.total - (i.paid || 0), 0)), "#/finance"]); }
  return A;
}

/* =================== الواجهة التنفيذية ومراقبة التأخير =================== */
const DELAY_MIN = () => +(co().delayMin || 15);
const POUR_GAP = () => +(co().pourGap || 30);
const minsAgo = iso => iso ? (Date.now() - new Date(iso).getTime()) / 60000 : null;
const atToday = (hhmm, addMin) => { const [h, m] = (hhmm || "07:00").split(":").map(Number); const d = new Date(); d.setHours(h, m + (addMin || 0), 0, 0); return d; };
function travelMin(o) { const a = plant(o.plantId), b = proj(o.projectId); return hasLL(a) && hasLL(b) ? Math.round(hav(LL(a), LL(b)) * ROAD / SPEED * 60) : 30; }
function plannedArrival(t) {
  const o = S.get("orders", t.orderId); if (!o || o.date !== BM.today() || !o.time) return null;
  const T = ordTickets(o.id).slice().sort((a, b) => a.no.localeCompare(b.no)), k = Math.max(0, T.findIndex(x => x.id === t.id));
  return atToday(o.time, o.type === "concrete" ? k * POUR_GAP() : 0);
}
/* يرجع { min, why, level } أو null */
function delayOf(t) {
  const o = S.get("orders", t.orderId); if (!o || o.date !== BM.today()) return null;
  const lim = DELAY_MIN(), plan = plannedArrival(t), now = Date.now(), ts = t.ts || {};
  if (t.status === "assigned" && plan) { const mustLoad = plan.getTime() - (travelMin(o) + LOADMIN) * 60000; const late = (now - mustLoad) / 60000; if (late > lim) return { min: Math.round(late), why: "لم تبدأ التحميل", level: late > lim * 2 ? "bad" : "warn" }; }
  if (t.status === "loading") { const m = minsAgo(ts.loading); if (m != null && m > LOADMIN + lim) return { min: Math.round(m - LOADMIN), why: "التحميل متأخر", level: "warn" }; }
  if (t.status === "departed") {
    if (S.mode !== "demo" && t.pos && minsAgo(t.pos.at) > 10) return { min: Math.round(minsAgo(t.pos.at)), why: "انقطاع إشارة الموقع", level: "warn" };
    const e = etaInfo(t); if (e && e.at && plan) { const late = (e.at.getTime() - plan.getTime()) / 60000; if (late > lim) return { min: Math.round(late), why: "الوصول المتوقع بعد الموعد", level: late > lim * 2 ? "bad" : "warn" }; }
  }
  if (t.status === "arrived") { const m = minsAgo(ts.arrived); if (m != null && m > 30) return { min: Math.round(m), why: "انتظار في الموقع قبل الصب", level: "warn" }; }
  if (t.status === "pouring") { const m = minsAgo(ts.pouring); if (m != null && m > 75) return { min: Math.round(m), why: "الصب أطول من المعتاد", level: "warn" }; }
  return null;
}
function delayedTickets() { return S.list("tickets").map(t => [t, delayOf(t)]).filter(x => x[1]).sort((a, b) => b[1].min - a[1].min); }

/* تنبيه فوري عند ظهور تأخير جديد */
const SEEN = new Set(JSON.parse(sessionStorage.getItem("bm-dl") || "[]"));
let SOUND = localStorage.getItem("bm-sound") !== "0";
function beep() { try { const C = new (window.AudioContext || window.webkitAudioContext)(), o = C.createOscillator(), g = C.createGain(); o.type = "sine"; o.frequency.value = 880; g.gain.setValueAtTime(.0001, C.currentTime); g.gain.exponentialRampToValueAtTime(.25, C.currentTime + .02); g.gain.exponentialRampToValueAtTime(.0001, C.currentTime + .6); o.connect(g).connect(C.destination); o.start(); o.stop(C.currentTime + .65); } catch (_) {} }
function watchDelays() {
  if (!me || !(can("exec.view") || can("orders.schedule"))) return;
  const fresh = delayedTickets().filter(([t, d]) => !SEEN.has(t.id + ":" + d.why));
  fresh.forEach(([t, d]) => {
    SEEN.add(t.id + ":" + d.why);
    const o = S.get("orders", t.orderId), msg = `${veh(t.vehicleId).code} — ${d.why} (${d.min} د) · ${proj(o.projectId).name}`;
    toast("⚠ " + msg, true);
    try { if (window.Notification && Notification.permission === "granted") new Notification("تأخير شاحنة — بيتومكس", { body: msg, tag: t.id }); } catch (_) {}
  });
  if (fresh.length && SOUND) beep();
  sessionStorage.setItem("bm-dl", JSON.stringify([...SEEN]));
}
setInterval(watchDelays, 20000);

/* الواجهة */
function execKpis() {
  const td = BM.today(), O = S.list("orders").filter(o => o.date === td && o.type === "concrete" && !["cancelled", "rejected"].includes(o.status));
  const planned = O.reduce((s, o) => s + (+(o.items.find(i => prod(i.productId).cat === "concrete") || {}).qty || 0), 0);
  const deliv = O.reduce((s, o) => s + (deliveredQty(o) || 0), 0);
  const V = S.list("vehicles"), onRoad = S.list("tickets").filter(t => ACTIVE.includes(t.status)).length;
  const dl = delayedTickets(), k = opsKpis(td);
  const mStart = td.slice(0, 8) + "01", sales = S.list("invoices").filter(i => i.date >= mStart).reduce((s, i) => s + i.total, 0);
  const late = S.list("invoices").filter(i => i.total - (i.paid || 0) > 0.01 && i.due < td).reduce((s, i) => s + i.total - (i.paid || 0), 0);
  const tile = (lbl, val, sub, cls) => `<div class="xk ${cls || ""}"><span>${lbl}</span><b>${val}</b>${sub ? `<small>${sub}</small>` : ""}</div>`;
  return tile("خرسانة اليوم", `${num(deliv, 1)} <i>/ ${num(planned, 1)} م³</i>`, `<span class="xbar"><em style="width:${planned ? Math.min(100, deliv / planned * 100) : 0}%"></em></span>`) +
    tile("شاحنات في الطريق", `${onRoad} <i>/ ${V.filter(v => v.status === "active").length}</i>`, "من الأسطول العامل") +
    tile("تأخيرات الآن", dl.length, dl.length ? "تحتاج متابعة" : "كل الشاحنات في الوقت", dl.length ? "bad" : "ok") +
    tile("الوصول في الموعد اليوم", k.onTime == null ? "—" : k.onTime + "٪", k.measured + " صبّة مقاسة") +
    tile("مبيعات الشهر", money(sales), "مفوتر شامل الضريبة") +
    tile("مستحقات متأخرة", money(late), "تجاوزت الاستحقاق", late > 0 ? "warn" : "");
}
function execDelays() {
  const dl = delayedTickets();
  if (!dl.length) return `<div class="xok">${ic("truck", 22)}<b>لا توجد شاحنات متأخرة</b><small>آخر فحص ${hm(new Date())}</small></div>`;
  return dl.map(([t, d]) => { const o = S.get("orders", t.orderId), p = proj(o.projectId), dr = user(t.driverId), c = cust(o.customerId);
    return `<article class="xd ${d.level}"><div class="xdh"><b>${esc(veh(t.vehicleId).code)}</b><span>+${d.min} د</span></div><p>${esc(d.why)}</p><small>${esc(t.no)} · ${esc(o.no)} · ${esc(p.name)}<br>${esc(c.name)}${plannedArrival(t) ? " · الموعد " + hm(plannedArrival(t)) : ""}</small>
    <div class="xda">${dr.phone ? `<a class="btn ghost sm" href="tel:${esc(dr.phone)}">${ic("phone", 15)}السائق</a>` : ""}${c.phone ? `<a class="btn ghost sm" target="_blank" rel="noopener" href="${wa(c.phone, `السلام عليكم ${c.name}، نعتذر عن تأخر الشاحنة ${veh(t.vehicleId).code} لطلبكم ${o.no}. ${etaTxt(etaInfo(t))}`)}">${ic("wa", 15)}إبلاغ العميل</a>` : ""}<a class="btn ghost sm" href="#/order/${o.id}">الطلب</a></div></article>`; }).join("");
}
function execPours() {
  const td = BM.today(), O = S.list("orders").filter(o => o.date === td && ["scheduled", "in_progress", "shipped", "delivered", "preparing"].includes(o.status)).sort((a, b) => (a.time || "").localeCompare(b.time || ""));
  if (!O.length) return `<p class="empty">لا توجد صبّات أو شحنات اليوم.</p>`;
  return `<table class="tbl"><thead><tr><th>الوقت</th><th>الطلب</th><th>العميل والموقع</th><th>التقدم</th><th>الشاحنات</th><th>الحالة</th></tr></thead><tbody>${O.map(o => { const T = ordTickets(o.id), q = (o.items.find(i => prod(i.productId).cat === "concrete") || {}).qty || 0, dq = deliveredQty(o) || 0, late = T.some(t => delayOf(t));
    return `<tr data-href="#/order/${o.id}" class="${late ? "xlate" : ""}"><td class="nw"><b>${esc(o.time || "—")}</b></td><td class="nw">${esc(o.no)}<small>${esc(mainProduct(o).split(" · ")[0])}</small></td><td>${esc(cust(o.customerId).name)}<small>${esc(proj(o.projectId).name)}</small></td><td style="min-width:150px">${o.type === "concrete" ? `<div class="prog sm"><span>${num(dq, 1)} / ${num(q, 1)} م³</span><div class="bar"><i style="width:${q ? Math.min(100, dq / q * 100) : 0}%"></i></div></div>` : "—"}</td><td class="nw">${T.map(t => `<span class="tdot ${delayOf(t) ? "bad" : ACTIVE.includes(t.status) ? "on" : t.status === "done" || t.status === "returned" ? "dn" : ""}" title="${esc(veh(t.vehicleId).code + " · " + tkLabel(t))}"></span>`).join("")}</td><td>${late ? `<span class="chip" style="--c:#D70015">متأخر</span>` : chip(o.status)}</td></tr>`; }).join("")}</tbody></table>`;
}
function execTrend() {
  const days = [...Array(14)].map((_, k) => BM.today(-13 + k));
  const vol = days.map(d => S.list("tickets").filter(t => (t.status === "done" || t.status === "returned") && (S.get("orders", t.orderId) || {}).date === d).reduce((s, t) => s + (+t.qty || 0), 0));
  const mx = Math.max(1, ...vol);
  const pl = {}; S.list("tickets").filter(t => (S.get("orders", t.orderId) || {}).date === BM.today()).forEach(t => { const o = S.get("orders", t.orderId); pl[o.plantId] = (pl[o.plantId] || 0) + (+t.qty || 0); });
  const fl = { active: 0, road: 0, maint: 0, idle: 0 }; S.list("vehicles").forEach(v => { if (v.status !== "active") fl.maint++; else if (S.list("tickets").some(t => t.vehicleId === v.id && ACTIVE.includes(t.status))) fl.road++; else fl.idle++; });
  return `<section class="card"><h2>الخرسانة المسلّمة — آخر 14 يومًا (م³)</h2><div class="vbars">${vol.map((v, k) => `<div class="vb" title="${days[k]}: ${num(v, 1)} م³"><i style="height:${v / mx * 100}%"></i></div>`).join("")}</div><div class="vlab"><span>${fmtDate(days[0])}</span><span>اليوم</span></div></section>
  <section class="card"><h2>المحطات والأسطول اليوم</h2>${(co().plants || []).map(p => `<div class="hb"><span>${esc(p.name)}</span><div class="bar"><i style="width:${(pl[p.id] || 0) / Math.max(1, ...Object.values(pl)) * 100}%"></i></div><b>${num(pl[p.id] || 0, 1)} م³</b></div>`).join("")}
  <div class="xfl"><div><b>${fl.road}</b><span>في الطريق</span></div><div><b>${fl.idle}</b><span>متاحة</span></div><div class="m"><b>${fl.maint}</b><span>صيانة</span></div></div></section>`;
}
function execView() {
  const perm = window.Notification ? Notification.permission : "denied";
  const body = `<div class="xtop"><div><b id="xclock">${hm(new Date())}</b><span>${fmtDate(BM.today())} · يتحدث تلقائيًا كل 15 ثانية</span></div><div class="acts">${perm === "default" ? `<button class="btn ghost sm" data-act="x-notif">${ic("bell", 16)}تفعيل إشعارات المتصفح</button>` : ""}<button class="btn ghost sm" data-act="x-sound">${SOUND ? "🔔 الصوت مفعّل" : "🔕 الصوت متوقف"}</button><button class="btn ghost sm" data-act="x-full">ملء الشاشة</button></div></div>
  <div class="xkpis" id="x-kpis">${execKpis()}</div>
  <div class="xgrid"><section class="card xmap"><div class="h2row"><h2>الخريطة الحية — المصانع والمواقع والشاحنات</h2><span class="xleg"><i class="l1"></i>في الطريق <i class="l2"></i>متأخرة <i class="l3"></i>موقع <i class="l4"></i>مصنع</span></div><div class="map xh" data-map="exec"></div></section>
  <section class="card xalerts"><h2>${ic("bell", 18)} تنبيهات التأخير</h2><div id="x-delays">${execDelays()}</div><p class="mut sm">الحد: ${DELAY_MIN()} دقيقة بعد الموعد، والفاصل بين الحمولات ${POUR_GAP()} دقيقة (من الإعدادات).</p></section></div>
  <section class="card flush"><h2 class="pad">صبّات وشحنات اليوم</h2><div class="scroll" id="x-pours">${execPours()}</div></section>
  <div class="grid2">${execTrend()}</div>`;
  return shell("exec", "الواجهة التنفيذية", body);
}
function execRefresh() {
  if (!me || !location.hash.startsWith("#/exec") || document.querySelector(".modal")) return;
  const set = (id, h) => { const el = document.getElementById(id); if (el) el.innerHTML = h; };
  set("x-kpis", execKpis()); set("x-delays", execDelays()); set("x-pours", execPours());
  const c = document.getElementById("xclock"); if (c) c.textContent = hm(new Date());
  MAPS.forEach(drawMap);
}
setInterval(execRefresh, 15000);

/* ---------- العرض والتوجيه ---------- */
let keepScroll = false;
function render() {
  if (!me) { app.innerHTML = loginView(); return; }
  const h = (location.hash || "").replace(/^#\/?/, ""), [r, id] = h.split("/");
  const def = me.role === "driver" ? "driver" : me.role === "manager" ? "exec" : "dashboard";
  const R = {
    dashboard: () => can("dashboard") || me.role === "customer" ? dashboardView() : null,
    orders: () => ordersView(), order: () => orderView(id),
    new: () => can("orders.create") ? newView() : null,
    dispatch: () => can("orders.schedule") || can("store.prepare") ? dispatchView() : null,
    driver: () => can("tickets.drive") || can("tickets.manage") ? driverView() : null,
    qc: () => can("qc.record") ? qcView() : null,
    finance: () => can("invoices.manage") || can("orders.approve_credit") ? financeView() : null,
    invoices: () => me.role === "customer" ? invoicesCustomerView() : null,
    projects: () => me.role === "customer" ? projectsCustomerView() : null,
    customers: () => can("customers.manage") ? customersView() : null,
    catalog: () => can("catalog.manage") ? catalogView() : null,
    fleet: () => can("fleet.manage") ? fleetView() : null,
    users: () => can("users.manage") ? usersView() : null,
    reports: () => can("reports.view") ? reportsView() : null,
    settings: () => can("settings.manage") ? settingsView() : null,
    audit: () => can("audit.view") ? auditView() : null,
    exec: () => can("exec.view") ? execView() : null
  };
  const html = (R[r] || R[def])() || R[def]();
  app.innerHTML = html;
  mountMaps();
  if (!keepScroll) window.scrollTo({ top: 0 });
  keepScroll = false;
}

/* ---------- الأحداث ---------- */
document.addEventListener("click", async e => {
  const tr = e.target.closest("tr[data-href]"); if (tr && !e.target.closest("a,button")) { location.hash = tr.dataset.href; return; }
  const b = e.target.closest("[data-act]"); if (!b) return;
  const a = b.dataset.act, id = b.dataset.id;
  try {
    if (a === "demo-login") { me = S.get("users", id); sessionStorage.setItem("bm-me", id); lastAct = Date.now(); logAudit("login", "session", { id: me.id, name: me.name }); location.hash = me.role === "driver" ? "#/driver" : me.role === "manager" ? "#/exec" : "#/dashboard"; render(); }
    else if (a === "logout") { await logAudit("logout", "session", { id: me.id, name: me.name }); stopShare(); await S.signOut(); me = null; sessionStorage.removeItem("bm-me"); location.hash = ""; render(); }
    else if (a === "reset-demo") { S.reset(); toast("تمت إعادة البيانات التجريبية"); if (me) me = S.get("users", me.id); render(); }
    else if (a === "menu") document.getElementById("side").classList.toggle("open");
    else if (a === "tab-login" || a === "tab-signup") { document.querySelectorAll(".tabs button").forEach(x => x.classList.toggle("on", x === b)); document.getElementById("su").hidden = a === "tab-login"; document.querySelector("#lf .btn").textContent = a === "tab-login" ? "دخول" : "إنشاء الحساب"; }
    else if (a.startsWith("o-")) await orderAction(a.slice(2), id);
    else if (a === "no-type") { NO.type = b.dataset.v; render(); }
    else if (a === "add-line") { NO.lines.push({ productId: "blk20", qty: "" }); render(); }
    else if (a === "rm-line") { NO.lines.splice(+b.dataset.i, 1); if (!NO.lines.length) NO.lines.push({ productId: "blk20", qty: "" }); render(); }
    else if (a === "add-project") projectModal(null, NO.customerId, p => { NO.projectId = p.id; });
    else if (a === "t-next") await ticketNext(id);
    else if (a === "share-on") { startShare(S.get("tickets", id)); keepScroll = true; render(); }
    else if (a === "geo-fill") { if (!navigator.geolocation) return toast("الجهاز لا يدعم تحديد الموقع", true); b.disabled = true; navigator.geolocation.getCurrentPosition(p => { const f = b.closest("form"); f.querySelector('[name="lat"]').value = p.coords.latitude.toFixed(6); f.querySelector('[name="lng"]').value = p.coords.longitude.toFixed(6); b.disabled = false; toast("تم تحديد الموقع"); }, () => { b.disabled = false; toast("تعذر تحديد الموقع — اسمح للمتصفح بالوصول", true); }, { enableHighAccuracy: true, timeout: 15000 }); }
    else if (a === "t-del") { await S.del("tickets", id); toast("تم حذف الحمولة"); render(); }
    else if (a === "t-print") printTicket(id);
    else if (a === "t-slump") { const t = S.get("tickets", id); modal("قياس الهبوط — " + t.no, field("الهبوط (مم)", inp("slump", t.slump ?? "", "number")) + field("درجة حرارة الخرسانة (°م)", inp("temp", t.temp ?? "", "number")), async d => { t.slump = d.slump === "" ? null : +d.slump; t.temp = d.temp === "" ? null : +d.temp; await S.put("tickets", t); toast("تم الحفظ"); }); }
    else if (a === "s-new") sampleModal(id);
    else if (a === "s-edit") { const s = S.get("samples", id); sampleModal(s.orderId, s); }
    else if (a === "ft") { FT = b.dataset.v; render(); }
    else if (a === "i-pay") payModal(S.get("invoices", id));
    else if (a === "i-print") printInvoice(id);
    else if (a === "c-new") customerModal(); else if (a === "c-edit") customerModal(S.get("customers", id));
    else if (a === "p-new") projectModal(null, id); else if (a === "p-edit") projectModal(S.get("projects", id));
    else if (a === "pr-new") productModal(); else if (a === "pr-edit") productModal(S.get("catalog", id));
    else if (a === "v-new") vehicleModal(); else if (a === "v-edit") vehicleModal(S.get("vehicles", id));
    else if (a === "u-new") userModal(); else if (a === "u-edit") userModal(S.get("users", id));
    else if (a === "perm-save" || a === "perm-reset") {
      const s = S.get("settings", "perms") || { id: "perms" };
      if (a === "perm-reset") s.matrix = JSON.parse(JSON.stringify(BM.DEFAULT_MATRIX));
      else { const m = {}; Object.keys(BM.ROLES).forEach(r => m[r] = []); document.querySelectorAll("[data-perm]").forEach(c => { const [r, p] = c.dataset.perm.split("|"); if (c.checked || c.disabled) m[r].push(p); }); s.matrix = m; }
      await S.put("settings", s); toast("تم حفظ الصلاحيات"); render();
    }
    else if (a === "dd-today") { DD = BM.today(); render(); }
    else if (a === "mt-log") maintModal(id);
    else if (a === "x-sound") { SOUND = !SOUND; localStorage.setItem("bm-sound", SOUND ? "1" : "0"); if (SOUND) beep(); keepScroll = true; render(); }
    else if (a === "x-notif") { if (window.Notification) await Notification.requestPermission(); keepScroll = true; render(); }
    else if (a === "x-full") { const el = document.documentElement; if (!document.fullscreenElement) el.requestFullscreen && el.requestFullscreen(); else document.exitFullscreen(); }
    else if (a === "prod-in") productionModal(id);
    else if (a === "stock-log") stockLogModal(id);
    else if (a === "q-cert") printQualityCert(id);
    else if (a === "stmt") printStatement(id);
    else if (a === "csv") exportCSV(b.dataset.v);
    else if (a === "backup-export") exportBackup();
  } catch (err) { toast(err.message || "حدث خطأ", true); }
});
document.addEventListener("input", e => {
  const t = e.target;
  if (t.dataset.af && t.type === "search") { AF.q = t.value; const pos = t.selectionStart; render(); const n = document.querySelector('[data-af="q"]'); if (n) { n.focus(); n.setSelectionRange(pos, pos); } }
  if (t.dataset.f) { F[t.dataset.f] = t.value; const pos = t.selectionStart; render(); const n = document.querySelector(`[data-f="${t.dataset.f}"]`); if (n && n.type === "search") { n.focus(); n.setSelectionRange(pos, pos); } }
  if (NO && t.hasAttribute("data-no")) { NO[t.name] = t.type === "checkbox" ? t.checked : t.value; if (t.name === "customerId") { NO.projectId = ""; render(); } else { const est = document.querySelector(".est b"); if (est) { const v = estimate(); est.textContent = v ? money(v) : "—"; } } }
  if (NO && t.dataset.line != null) { NO.lines[+t.dataset.line][t.dataset.k] = t.value; const est = document.querySelector(".est b"); if (est) { const v = estimate(); est.textContent = v ? money(v) : "—"; } }
});
document.addEventListener("change", e => {
  const t = e.target;
  if (t.hasAttribute("data-geo-link")) { const m = t.value.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/) || t.value.match(/[?&](?:q|ll|query)=(-?\d+\.\d+),(-?\d+\.\d+)/) || t.value.match(/(-?\d{1,2}\.\d{3,}),\s*(-?\d{1,3}\.\d{3,})/); if (m) { const f = t.closest("form"); f.querySelector('[name="lat"]').value = m[1]; f.querySelector('[name="lng"]').value = m[2]; toast("تم استخراج الإحداثيات من الرابط"); } }
  if (t.name === "v" && t.closest(".modal")) { const v = S.get("vehicles", t.value), d = t.closest(".modal").querySelector('[name="d"]'); if (v && v.driverId && d) d.value = v.driverId; }
  if (t.dataset.actChange === "dd") { DD = t.value || BM.today(); render(); }
  if (t.dataset.actChange === "rd") { RD = +t.value; render(); }
  if (t.dataset.actFile === "backup" && t.files[0]) importBackup(t.files[0]);
  if (t.dataset.af && t.tagName === "SELECT") { AF[t.dataset.af] = t.value; render(); }
  if (NO && t.hasAttribute("data-no") && (t.tagName === "SELECT" || t.type === "checkbox")) { NO[t.name] = t.type === "checkbox" ? t.checked : t.value; if (t.name === "customerId") NO.projectId = ""; render(); }
  if (NO && t.dataset.line != null && t.tagName === "SELECT") { NO.lines[+t.dataset.line][t.dataset.k] = t.value; render(); }
});
document.addEventListener("submit", async e => {
  if (e.target.id === "nof") { e.preventDefault(); const d = document.getElementById("directQuote"); try { await submitNew(d && d.checked); } catch (err) { toast(err.message, true); } }
  if (e.target.id === "sf") { e.preventDefault(); const d = Object.fromEntries(new FormData(e.target).entries()); const c = co(); const old = c.plants || [];
    Object.assign(c, { name: d.name, brand: d.brand, vatNo: (d.vatNo || "").replace(/\D/g, ""), crNo: d.crNo || "", address: d.address || "", idleMin: +d.idleMin || 0, delayMin: +d.delayMin || 15, pourGap: +d.pourGap || 30, whatsapp: d.whatsapp.replace(/\D/g, ""), vatRate: +d.vatRate, quoteDays: +d.quoteDays, mixerDefault: +d.mixerDefault, plants: d.plants.split("\n").map(x => x.trim()).filter(Boolean).map((line, i) => { const [n, ll] = line.split("|").map(x => x.trim()); const ex = old.find(p => p.name === n) || { id: "pl" + (i + 1) + "_" + Date.now().toString(36), name: n }; const m = (ll || "").match(/(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)/); return Object.assign({}, ex, { name: n }, m ? { lat: +m[1], lng: +m[2] } : {}); }) });
    await S.put("settings", c); toast("تم الحفظ"); }
  if (e.target.id === "lf") { e.preventDefault(); const d = Object.fromEntries(new FormData(e.target).entries()), er = document.getElementById("lerr"); er.textContent = "";
    try { const signup = !document.getElementById("su").hidden;
      if (signup) { await S.signUp(d.email, d.password, d.name, d.phone); er.textContent = "تم إنشاء الحساب. إذا طُلب منك تأكيد البريد، أكّده ثم سجّل الدخول."; return; }
      me = await S.signIn(d.email, d.password); if (!me) throw new Error("لم يكتمل ملف المستخدم بعد"); if (!me.active) { me = null; throw new Error("الحساب موقوف، تواصل مع الإدارة"); }
      await S.loadAll(); lastAct = Date.now(); logAudit("login", "session", { id: me.id, name: me.name }); render();
    } catch (err) { er.textContent = err.message || "تعذر الدخول"; } }
});
addEventListener("hashchange", () => { document.getElementById("side") && document.getElementById("side").classList.remove("open"); if (!location.hash.startsWith("#/new")) NO = null; render(); });

/* ---------- البدء ---------- */
(async () => {
  /* قفل النسخة التجريبية بعد انتهاء فترة الاطلاع */
  const LK = (window.BM_CONFIG || {}).locked;
  if (LK) {
    const ph = LK.whatsapp || "966596198999", shown = LK.phone || "0596198999";
    document.title = "انتهت فترة الاطلاع — بيتومكس";
    document.getElementById("app").innerHTML = `<main class="lock"><div class="lockc">
      <div class="sdb"><svg viewBox="0 0 232 220" aria-hidden="true"><g transform="translate(4,10)" fill-rule="evenodd" fill="#B8935A"><path d="M 50 40 C 80 18 132 18 158 30 C 174 38 180 52 180 72 L 180 90 C 178 100 172 106 160 110 L 146 118 C 130 126 110 126 94 122 C 74 118 58 130 48 148 C 40 164 32 186 28 200 L 10 200 L 6 184 C 4 140 10 90 26 62 C 32 52 40 46 50 40 Z M 143.5 62 A 5.5 5.5 0 1 0 132.5 62 A 5.5 5.5 0 1 0 143.5 62 Z"/><path d="M 158 68 C 188 74 214 88 224 112 L 216 106 C 202 100 180 102 162 104 L 150 116 Z"/></g></svg><div><b>SHAHEEN</b><span>شاهين ديزاين</span></div></div>
      <i class="lockdiv"></i>
      <svg width="120" height="38" viewBox="0 0 1128 362" role="img" aria-label="بيتومكس"><use href="#bm-logo" width="1128" height="551"/></svg>
      <span class="lockic"><svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="10" width="16" height="11" rx="2.5"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg></span>
      <h1>تم الانتهاء من الاطلاع على النسخة التجريبية</h1>
      <p>شكرًا لاهتمامكم بنظام بيتومكس. لتفعيل النظام أو الاستفسار، فضلًا التواصل معنا عبر واتساب.</p>
      <a class="btn pri lockbtn" target="_blank" rel="noopener" href="https://wa.me/${ph}?text=${encodeURIComponent("السلام عليكم، أرغب بمتابعة نظام بيتومكس")}">${ic("wa", 20)}تواصل واتساب ${shown}</a>
</div></main>`;
    const ld = document.getElementById("loader"); if (ld) { ld.classList.add("done"); setTimeout(() => ld.remove(), 500); }
    return;
  }
  try {
    await S.init();
    if (S.mode === "demo") { const id = sessionStorage.getItem("bm-me"); me = id ? S.get("users", id) : null; }
    else { me = await S.session(); if (me) await S.loadAll(); }
  } catch (err) { console.error(err); }
  render();
  const ld = document.getElementById("loader"); if (ld) { ld.classList.add("done"); setTimeout(() => ld.remove(), 500); }
})();
})();
