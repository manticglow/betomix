/* بيتومكس — طبقة البيانات: الأدوار، الصلاحيات، الحالات، البيانات التجريبية، والتخزين (تجريبي محلي أو Supabase) */
(function () {
const BM = window.BM = window.BM || {};

/* ---------- الأدوار ---------- */
BM.ROLES = {
  admin: "مدير النظام", manager: "الإدارة", sales: "المبيعات", finance: "المالية",
  dispatch: "التشغيل والجدولة", qc: "الجودة والمختبر", store: "مستودع المنتجات",
  hr: "الموارد البشرية", driver: "سائق", customer: "عميل"
};

/* ---------- الصلاحيات ---------- */
BM.PERMS = [
  ["dashboard", "لوحة التحكم"],
  ["orders.view_all", "عرض كل الطلبات"],
  ["orders.create", "إنشاء طلب"],
  ["orders.quote", "إصدار عرض السعر"],
  ["orders.accept", "اعتماد العرض نيابة عن العميل"],
  ["orders.approve_credit", "الاعتماد المالي"],
  ["orders.schedule", "الجدولة وإسناد الخلاطات"],
  ["orders.cancel", "إلغاء أو رفض الطلب"],
  ["tickets.drive", "تحديث حالة الحمولة (سائق)"],
  ["tickets.manage", "إدارة الحمولات"],
  ["store.prepare", "تجهيز وشحن المنتجات"],
  ["qc.record", "تسجيل نتائج الجودة"],
  ["invoices.manage", "الفواتير والدفعات"],
  ["customers.manage", "العملاء والمشاريع"],
  ["catalog.manage", "المنتجات والأسعار والمخزون"],
  ["fleet.manage", "الأسطول"],
  ["users.manage", "المستخدمين والصلاحيات"],
  ["reports.view", "التقارير"],
  ["settings.manage", "الإعدادات"],
  ["exec.view", "الواجهة التنفيذية"],
  ["audit.view", "سجل التدقيق"],
  ["backup.manage", "النسخ الاحتياطي والتصدير"],
  ["hr.self", "خدماتي: الحضور والطلبات"],
  ["hr.manage", "الموارد البشرية"]
];
const ALL = BM.PERMS.map(p => p[0]);
BM.DEFAULT_MATRIX = {
  admin: ALL.slice(),
  manager: ["dashboard", "orders.view_all", "orders.create", "orders.quote", "orders.accept", "orders.approve_credit", "orders.schedule", "orders.cancel", "tickets.manage", "store.prepare", "qc.record", "invoices.manage", "customers.manage", "catalog.manage", "fleet.manage", "reports.view", "audit.view", "exec.view", "hr.self", "hr.manage"],
  sales: ["dashboard", "orders.view_all", "orders.create", "orders.quote", "orders.accept", "orders.cancel", "customers.manage", "reports.view", "hr.self"],
  finance: ["dashboard", "orders.view_all", "orders.approve_credit", "orders.cancel", "invoices.manage", "customers.manage", "reports.view", "hr.self"],
  dispatch: ["dashboard", "orders.view_all", "orders.schedule", "tickets.manage", "fleet.manage", "store.prepare", "hr.self"],
  qc: ["dashboard", "orders.view_all", "qc.record", "hr.self"],
  store: ["dashboard", "orders.view_all", "store.prepare", "tickets.manage", "catalog.manage", "hr.self"],
  hr: ["dashboard", "hr.self", "hr.manage", "reports.view"],
  driver: ["tickets.drive", "hr.self"],
  customer: ["orders.create"]
};

/* ---------- الحالات ---------- */
BM.STATUS = {
  new: ["جديد", "#0071E3"], quoted: ["عرض سعر مرسل", "#8E44AD"], accepted: ["اعتمده العميل", "#B85400"],
  credit_hold: ["موقوف ماليًا", "#D70015"], credit_ok: ["معتمد ماليًا", "#1F8F4E"],
  scheduled: ["مجدول", "#0A7E8C"], preparing: ["قيد التجهيز", "#0A7E8C"], shipped: ["تم الشحن", "#B85400"],
  in_progress: ["جاري التوريد", "#B85400"], delivered: ["اكتمل التسليم", "#1F8F4E"],
  invoiced: ["مفوتر", "#636265"], paid: ["مسدد", "#1D1D1F"], cancelled: ["ملغي", "#8E8E93"], rejected: ["مرفوض", "#8E8E93"]
};
BM.FLOW = {
  concrete: ["new", "quoted", "accepted", "credit_ok", "scheduled", "in_progress", "delivered", "invoiced", "paid"],
  products: ["new", "quoted", "accepted", "credit_ok", "preparing", "shipped", "delivered", "invoiced", "paid"]
};
BM.TICKET = {
  concrete: [["assigned", "مسندة"], ["loading", "تحميل"], ["departed", "انطلقت"], ["arrived", "وصلت الموقع"], ["pouring", "بدء الصب"], ["done", "انتهى الصب"], ["returned", "عادت للمصنع"]],
  products: [["assigned", "مسندة"], ["loading", "تحميل"], ["departed", "انطلقت"], ["arrived", "وصلت الموقع"], ["done", "تم التسليم"]]
};
BM.VEHICLES = { mixer: "خلاطة", pump: "مضخة", flatbed: "سطحة / دينّا", tipper: "قلاب" };
BM.CATS = { concrete: "خرسانة جاهزة", block: "بلوك وطابوق", curb: "بردورات", interlock: "انترلوك", aggregate: "رمل وبحص", service: "خدمات" };

/* ---------- أدوات ---------- */
BM.uid = p => (p || "x") + "_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
BM.today = (d = 0) => { const t = new Date(); t.setDate(t.getDate() + d); return t.toISOString().slice(0, 10); };
BM.now = () => new Date().toISOString();

/* ---------- البيانات التجريبية ---------- */
function seed() {
  const c = [], P = (id, cat, name, unit, price, stock, extra) => c.push(Object.assign({ id, cat, name, unit, price, stock: stock ?? null, minStock: stock == null ? null : Math.round(stock * 0.25), active: true }, extra || {}));
  [["c15", 15], ["c20", 20], ["c25", 25], ["c30", 30], ["c35", 35], ["c40", 40], ["c45", 45], ["c50", 50]].forEach(([id, f], i) => P(id, "concrete", "خرسانة C" + f, "م³", 190 + i * 15, null, { fc: f }));
  P("c30src", "concrete", "خرسانة C30 مقاومة للأملاح (SRC)", "م³", 245, null, { fc: 30 });
  P("blk10", "block", "بلوك مفرغ 10 سم", "حبة", 2.2, 18000); P("blk15", "block", "بلوك مفرغ 15 سم", "حبة", 2.7, 14000);
  P("blk20", "block", "بلوك مفرغ 20 سم", "حبة", 3.2, 21000); P("blk20s", "block", "بلوك مصمت 20 سم", "حبة", 4.1, 6000);
  P("curb", "curb", "بردورة خرسانية", "حبة", 17, 450);
  P("int6", "interlock", "انترلوك 6 سم رمادي", "م²", 32, 3500); P("int8", "interlock", "انترلوك 8 سم ملوّن", "م²", 41, 1800);
  P("sand", "aggregate", "رمل مغسول", "م³", 60, 900); P("g38", "aggregate", "بحص 3/8", "م³", 70, 700); P("g34", "aggregate", "بحص 3/4", "م³", 68, 650);
  P("pump", "service", "خدمة مضخة (للصبّة)", "صبّة", 900); P("trans", "service", "نقل منتجات", "رحلة", 250);

  const users = [
    ["u_admin", "مدير النظام", "admin"], ["u_mgr", "المدير العام", "manager"], ["u_sales", "مندوب المبيعات", "sales"],
    ["u_fin", "المحاسب", "finance"], ["u_disp", "مشرف التشغيل", "dispatch"], ["u_qc", "مهندس الجودة", "qc"],
    ["u_store", "أمين المستودع", "store"], ["u_hr", "أخصائية الموارد البشرية", "hr"], ["u_d1", "سائق — خلاطة BM-101", "driver"], ["u_d2", "سائق — خلاطة BM-102", "driver"],
    ["u_d3", "سائق — سطحة BM-301", "driver"], ["u_cus1", "مؤسسة البناء المتين (عميل)", "customer", "cus1"], ["u_cus2", "شركة الأفق للمقاولات (عميل)", "customer", "cus2"]
  ].map(([id, name, role, customerId]) => ({ id, name, role, customerId: customerId || null, phone: "", active: true }));
  const HRD = { u_admin: ["تقنية المعلومات", "مدير النظام", 2019], u_mgr: ["الإدارة", "المدير العام", 2016], u_sales: ["المبيعات", "مندوب مبيعات", 2022], u_fin: ["المالية", "محاسب", 2021], u_disp: ["التشغيل", "مشرف تشغيل", 2018], u_qc: ["الجودة", "مهندس جودة", 2023], u_store: ["المستودع", "أمين مستودع", 2020], u_hr: ["الموارد البشرية", "أخصائية موارد بشرية", 2024], u_d1: ["الأسطول", "سائق خلاطة", 2017], u_d2: ["الأسطول", "سائق خلاطة", 2021], u_d3: ["الأسطول", "سائق سطحة", 2024] };
  let en = 1001; users.forEach(u => { const h = HRD[u.id]; if (!h) return; Object.assign(u, { empNo: "E" + (en++), dept: h[0], title: h[1], joinDate: h[2] + "-0" + (1 + (en % 8)) + "-15" }); });

  const customers = [
    { id: "cus1", name: "مؤسسة البناء المتين", phone: "966500000001", city: "المدينة المنورة", terms: "credit", creditLimit: 150000, vat: "", cr: "", active: true },
    { id: "cus2", name: "شركة الأفق للمقاولات", phone: "966500000002", city: "المدينة المنورة", terms: "credit", creditLimit: 60000, vat: "", cr: "", active: true },
    { id: "cus3", name: "عميل نقدي — أفراد", phone: "966500000003", city: "المدينة المنورة", terms: "cash", creditLimit: 0, vat: "", cr: "", active: true }
  ];
  const projects = [
    { id: "prj1", customerId: "cus1", name: "فيلا سكنية — حي الملك فهد", city: "المدينة المنورة", contact: "م. سامي", phone: "966500000011", map: "", lat: 24.4935, lng: 39.6342 },
    { id: "prj2", customerId: "cus1", name: "مبنى تجاري — طريق الملك عبدالله", city: "المدينة المنورة", contact: "م. خالد", phone: "966500000012", map: "", lat: 24.4705, lng: 39.6105 },
    { id: "prj3", customerId: "cus2", name: "مستودعات — المدن الصناعية", city: "المدينة المنورة", contact: "أ. فهد", phone: "966500000013", map: "", lat: 24.4180, lng: 39.5600 }
  ];
  const vehicles = [
    { id: "v1", code: "BM-101", type: "mixer", capacity: 10, plate: "", driverId: "u_d1", status: "active", istimaraExp: BM.today(240), insuranceExp: BM.today(19), inspectionExp: BM.today(150), odometer: 84210, nextServiceKm: 84500 },
    { id: "v2", code: "BM-102", type: "mixer", capacity: 10, plate: "", driverId: "u_d2", status: "active", istimaraExp: BM.today(300), insuranceExp: BM.today(200), inspectionExp: BM.today(-3), odometer: 61200, nextServiceKm: 70000 },
    { id: "v3", code: "BM-103", type: "mixer", capacity: 9, plate: "", driverId: null, status: "maintenance", istimaraExp: BM.today(90), insuranceExp: BM.today(120), inspectionExp: BM.today(60), odometer: 120400, nextServiceKm: 120000 },
    { id: "v4", code: "BM-P01", type: "pump", capacity: 0, plate: "", driverId: null, status: "active", istimaraExp: BM.today(180), insuranceExp: BM.today(180), inspectionExp: BM.today(180), odometer: 40100, nextServiceKm: 45000 },
    { id: "v5", code: "BM-301", type: "flatbed", capacity: 0, plate: "", driverId: "u_d3", status: "active", istimaraExp: BM.today(400), insuranceExp: BM.today(260), inspectionExp: BM.today(100), odometer: 30500, nextServiceKm: 35000 },
    { id: "v6", code: "BM-401", type: "tipper", capacity: 18, plate: "", driverId: null, status: "active", istimaraExp: BM.today(25), insuranceExp: BM.today(330), inspectionExp: BM.today(210), odometer: 99800, nextServiceKm: 105000 }
  ];
  const settings = [
    { id: "company", name: "شركة صاب طيبة للخرسانة الجاهزة والمقاولات المحدودة", brand: "بيتومكس", vatNo: "", crNo: "", address: "المدينة المنورة — المدن الصناعية، شارع 87", idleMin: 30, delayMin: 15, pourGap: 30, workStart: "07:00", workEnd: "16:00", graceMin: 10, annualLeave: 21, vatRate: 0.15, whatsapp: "966500000000", quoteDays: 7, mixerDefault: 10, plants: [{ id: "pl1", name: "المصنع الرئيسي — المدن الصناعية", lat: 24.4262, lng: 39.5468 }, { id: "pl2", name: "محطة وادي الفرع", lat: 23.9910, lng: 39.0860 }] },
    { id: "perms", matrix: BM.DEFAULT_MATRIX }
  ];
  const orders = [], tickets = [], samples = [], invoices = [], payments = [];
  const hist = (status, by, note, d) => ({ status, by, note: note || "", at: d || BM.now() });
  // أوقات الصبّة الجارية نسبةً للوقت الحالي حتى تظهر المحاكاة واقعية في أي ساعة
  const nowM = new Date().getHours() * 60 + new Date().getMinutes(), base = Math.max(45, nowM - 40);
  const hhmm = m => { m = Math.max(0, Math.min(1439, Math.round(m))); return String(Math.floor(m / 60)).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0"); };
  const isoAgo = m => new Date(Date.now() - m * 60000).toISOString();
  // طلب 1: مجدول اليوم وجاري
  orders.push({ id: "o1", no: "BM-1001", type: "concrete", customerId: "cus1", projectId: "prj1", element: "سقف الدور الأول", items: [{ productId: "c30", qty: 30, price: 235 }, { productId: "pump", qty: 1, price: 900 }], date: BM.today(0), time: hhmm(base), pump: true, slump: "120", plantId: "pl1", notes: "", status: "in_progress", validUntil: BM.today(5), createdBy: "u_cus1", history: [hist("new", "u_cus1"), hist("quoted", "u_sales"), hist("accepted", "u_cus1"), hist("credit_ok", "u_fin"), hist("scheduled", "u_disp"), hist("in_progress", "u_d1")] });
  tickets.push({ id: "t1", orderId: "o1", no: "DT-5001", vehicleId: "v1", driverId: "u_d1", qty: 10, status: "done", times: { loading: hhmm(base - 45), departed: hhmm(base - 30), arrived: hhmm(base - 3), pouring: hhmm(base + 2), done: hhmm(base + 30) }, ts: { loading: isoAgo(85), departed: isoAgo(70), arrived: isoAgo(43), pouring: isoAgo(38), done: isoAgo(10) }, receiver: "م. سامي", water: 0, slump: 120 });
  tickets.push({ id: "t2", orderId: "o1", no: "DT-5002", vehicleId: "v2", driverId: "u_d2", qty: 10, status: "departed", times: { loading: hhmm(nowM - 22), departed: hhmm(nowM - 7) }, ts: { loading: isoAgo(22), departed: isoAgo(7) }, slump: 115 });
  tickets.push({ id: "t3", orderId: "o1", no: "DT-5003", vehicleId: "v1", driverId: "u_d1", qty: 10, status: "assigned", times: {} });
  samples.push({ id: "s1", orderId: "o1", ticketId: "t1", cubes: 6, fc: 30, cast: BM.today(0), r7: null, r28: null });
  // طلب 2: عرض سعر بانتظار العميل
  orders.push({ id: "o2", no: "BM-1002", type: "concrete", customerId: "cus2", projectId: "prj3", element: "قواعد", items: [{ productId: "c35", qty: 45, price: 250 }], date: BM.today(2), time: "06:30", pump: false, slump: "100", plantId: "pl2", notes: "الدخول من البوابة الشرقية", status: "quoted", validUntil: BM.today(7), createdBy: "u_sales", history: [hist("new", "u_sales"), hist("quoted", "u_sales")] });
  // طلب 3: جديد من العميل
  orders.push({ id: "o3", no: "BM-1003", type: "products", customerId: "cus1", projectId: "prj2", element: "", items: [{ productId: "blk20", qty: 4000, price: null }, { productId: "int8", qty: 300, price: null }], date: BM.today(3), time: "08:00", pump: false, slump: "", plantId: "pl1", notes: "", status: "new", createdBy: "u_cus1", history: [hist("new", "u_cus1")] });
  // طلب 4: مسلّم ومفوتر جزئيًا مدفوع
  orders.push({ id: "o4", no: "BM-0998", type: "concrete", customerId: "cus1", projectId: "prj1", element: "قواعد", items: [{ productId: "c30", qty: 20, price: 235 }], date: BM.today(-21), time: "07:00", pump: false, slump: "120", plantId: "pl1", notes: "", status: "invoiced", createdBy: "u_sales", history: [hist("new", "u_sales"), hist("quoted", "u_sales"), hist("accepted", "u_cus1"), hist("credit_ok", "u_fin"), hist("scheduled", "u_disp"), hist("in_progress", "u_d1"), hist("delivered", "u_d1"), hist("invoiced", "u_fin")] });
  tickets.push({ id: "t4", orderId: "o4", no: "DT-4990", vehicleId: "v1", driverId: "u_d1", qty: 10, status: "returned", times: { loading: "06:30", departed: "06:45", arrived: "07:10", pouring: "07:15", done: "07:50", returned: "08:20" }, receiver: "م. سامي", water: 0, slump: 120 });
  tickets.push({ id: "t5", orderId: "o4", no: "DT-4991", vehicleId: "v2", driverId: "u_d2", qty: 10, status: "returned", times: { loading: "06:50", departed: "07:05", arrived: "07:30", pouring: "07:50", done: "08:25", returned: "08:55" }, receiver: "م. سامي", water: 40, slump: 130 });
  samples.push({ id: "s2", orderId: "o4", ticketId: "t4", cubes: 6, fc: 30, cast: BM.today(-21), r7: 24.5, r28: 36.2 });
  invoices.push({ id: "i1", no: "INV-3001", orderId: "o4", customerId: "cus1", date: BM.today(-20), due: BM.today(10), lines: [{ name: "خرسانة C30", qty: 20, unit: "م³", price: 235 }], subtotal: 4700, vat: 705, total: 5405, paid: 2000 });
  payments.push({ id: "p1", invoiceId: "i1", customerId: "cus1", amount: 2000, method: "تحويل بنكي", date: BM.today(-10), ref: "" });
  // طلب 5: موقوف ماليًا
  orders.push({ id: "o5", no: "BM-1004", type: "concrete", customerId: "cus2", projectId: "prj3", element: "أرضية مستودع", items: [{ productId: "c30", qty: 260, price: 230 }], date: BM.today(4), time: "05:30", pump: true, slump: "120", plantId: "pl1", notes: "", status: "credit_hold", createdBy: "u_sales", history: [hist("new", "u_sales"), hist("quoted", "u_sales"), hist("accepted", "u_cus2"), hist("credit_hold", "u_fin", "الطلب يتجاوز الحد الائتماني")] });
  const maintenance = [
    { id: "m1", vehicleId: "v3", date: BM.today(-2), kind: "إصلاح", desc: "تسريب هيدروليك في الحلة", cost: 2800, odometer: 120400, by: "u_disp" },
    { id: "m2", vehicleId: "v1", date: BM.today(-40), kind: "صيانة دورية", desc: "تغيير زيت وفلاتر", cost: 950, odometer: 79500, by: "u_disp" }
  ];
  /* الحضور: آخر 25 يومًا (بدون الجمعة) لكل الموظفين */
  const attendance = [], staff = users.filter(u => u.role !== "customer");
  const rnd = (a, b) => { let h = 0; const t = a + "|" + b; for (let i = 0; i < t.length; i++) h = (h * 31 + t.charCodeAt(i)) | 0; return Math.abs(h % 1000) / 1000; };
  const isoAt = (d, m) => { const x = new Date(d + "T00:00:00"); x.setMinutes(m); return x.toISOString(); };
  for (let k = 25; k >= 0; k--) {
    const d = BM.today(-k), wd = new Date(d + "T12:00").getDay(); if (wd === 5) continue;
    staff.forEach(u => {
      const r = rnd(u.id, d);
      if (u.id === "u_store" && k <= 2) return; // في إجازة
      if (k === 0) { if (u.id === "u_qc" || nowM < 7 * 60 + 5) return; }
      if (r < 0.05 && k > 0) return; // غياب
      const inM = 7 * 60 - 12 + Math.round(r * 30) + (u.id === "u_sales" && k === 0 ? 25 : 0) + (r > 0.85 ? 18 : 0);
      const rec = { id: "at_" + u.id + "_" + d, userId: u.id, date: d, in: isoAt(d, inM), inLoc: null };
      if (k > 0) { rec.out = isoAt(d, 16 * 60 + Math.round(rnd(d, u.id) * 40) - 10); }
      attendance.push(rec);
    });
  }
  /* طلبات الموظفين */
  const H = (st, by, at, note) => ({ status: st, by, at, note: note || "" });
  const hrreq = [
    { id: "hr1", no: "HR-1001", userId: "u_d1", type: "leave", sub: "annual", from: BM.today(12), to: BM.today(18), days: 6, reason: "إجازة عائلية", status: "pending", at: isoAgo(60 * 20), history: [H("pending", "u_d1", isoAgo(60 * 20))] },
    { id: "hr2", no: "HR-1002", userId: "u_sales", type: "permission", date: BM.today(1), fromT: "13:00", toT: "15:00", reason: "مراجعة حكومية", status: "pending", at: isoAgo(90), history: [H("pending", "u_sales", isoAgo(90))] },
    { id: "hr3", no: "HR-1003", userId: "u_qc", type: "salary_cert", to: "البنك الأهلي", lang: "ar", reason: "طلب تمويل", status: "pending", at: isoAgo(300), history: [H("pending", "u_qc", isoAgo(300))] },
    { id: "hr4", no: "HR-1004", userId: "u_store", type: "leave", sub: "annual", from: BM.today(-2), to: BM.today(3), days: 5, reason: "سفر", status: "approved", at: isoAgo(60 * 24 * 9), history: [H("pending", "u_store", isoAgo(60 * 24 * 9)), H("approved", "u_hr", isoAgo(60 * 24 * 8), "معتمد")] },
    { id: "hr5", no: "HR-1005", userId: "u_disp", type: "advance", amount: 3000, months: 3, reason: "ظرف طارئ", status: "rejected", at: isoAgo(60 * 24 * 15), history: [H("pending", "u_disp", isoAgo(60 * 24 * 15)), H("rejected", "u_mgr", isoAgo(60 * 24 * 14), "تجاوز الحد المسموح للسلف هذا الربع")] },
    { id: "hr6", no: "HR-1006", userId: "u_fin", type: "experience", to: "لمن يهمه الأمر", lang: "ar", reason: "", status: "approved", at: isoAgo(60 * 24 * 20), history: [H("pending", "u_fin", isoAgo(60 * 24 * 20)), H("approved", "u_hr", isoAgo(60 * 24 * 19))] }
  ];
  const stocklog = [{ id: "sl1", productId: "blk20", date: BM.today(-1), qty: 6000, kind: "إنتاج", note: "إنتاج وردية الصباح", by: "u_store" }];
  samples.push({ id: "s3", orderId: "o4", ticketId: "t5", cubes: 3, fc: 30, cast: BM.today(-7), r7: null, r28: null });
  invoices.push({ id: "i0", no: "INV-2998", orderId: "o4", customerId: "cus2", date: BM.today(-75), due: BM.today(-45), issuedAt: new Date(Date.now() - 75 * 864e5).toISOString(), lines: [{ name: "بلوك مفرغ 20 سم", qty: 5000, unit: "حبة", price: 3.2 }], subtotal: 16000, vat: 2400, total: 18400, paid: 8000 });
  payments.push({ id: "p0", invoiceId: "i0", customerId: "cus2", amount: 8000, method: "شيك", date: BM.today(-50), ref: "" });
  return { catalog: c, users, customers, projects, vehicles, settings, orders, tickets, samples, invoices, payments, maintenance, stocklog, audit: [], attendance, hrreq };
}
BM.TABLES = ["catalog", "users", "customers", "projects", "vehicles", "settings", "orders", "tickets", "samples", "invoices", "payments", "maintenance", "stocklog", "audit", "attendance", "hrreq"];

/* ---------- التخزين ---------- */
const LS = "bm-portal-v2";
BM.store = {
  mode: "demo", sb: null, cache: {},
  cfg() { return Object.assign({}, window.BM_CONFIG || {}); },
  async init() {
    const cfg = this.cfg();
    if (cfg.supabaseUrl && cfg.supabaseAnonKey && window.supabase) {
      this.mode = "supabase";
      this.sb = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey);
    } else {
      let d = null;
      try { d = JSON.parse(localStorage.getItem(LS) || "null"); } catch (e) {}
      this.cache = d || seed();
      this.migrate();
      this.save();
    }
  },
  /* ترقية بيانات محفوظة من نسخة سابقة */
  migrate() {
    const C = this.cache;
    ["maintenance", "stocklog", "audit", "attendance", "hrreq"].forEach(t => { C[t] = C[t] || []; });
    const pm = (C.settings || []).find(x => x.id === "perms");
    if (pm && pm.matrix) { pm.matrix.admin = BM.PERMS.map(p => p[0]); ["audit.view", "exec.view", "hr.self", "hr.manage"].forEach(k => { if (pm.matrix.manager && !pm.matrix.manager.includes(k)) pm.matrix.manager.push(k); });
      ["sales", "finance", "dispatch", "qc", "store", "driver"].forEach(r => { if (pm.matrix[r] && !pm.matrix[r].includes("hr.self")) pm.matrix[r].push("hr.self"); });
      if (!pm.matrix.hr) pm.matrix.hr = BM.DEFAULT_MATRIX.hr.slice(); }
    const co = (C.settings || []).find(x => x.id === "company");
    if (co) { co.workStart = co.workStart || "07:00"; co.workEnd = co.workEnd || "16:00"; if (co.graceMin == null) co.graceMin = 10; co.annualLeave = co.annualLeave || 21; co.idleMin = co.idleMin || 30; if (co.vatNo == null) co.vatNo = ""; if (co.crNo == null) co.crNo = ""; if (co.address == null) co.address = ""; }
    (C.catalog || []).forEach(p => { if (p.minStock === undefined) p.minStock = p.stock == null ? null : Math.round(p.stock * 0.25); });
  },
  save() { if (this.mode === "demo") { try { localStorage.setItem(LS, JSON.stringify(this.cache)); } catch (e) {} } },
  reset() { this.cache = seed(); this.save(); },
  list(t) { return this.cache[t] || []; },
  get(t, id) { return this.list(t).find(x => x.id === id) || null; },
  async put(t, obj) {
    obj.updatedAt = BM.now();
    const arr = this.cache[t] = this.cache[t] || [];
    const i = arr.findIndex(x => x.id === obj.id);
    if (i >= 0) arr[i] = obj; else arr.push(obj);
    if (this.mode === "demo") { this.save(); return obj; }
    if (t === "users") {
      const { error } = await this.sb.from("profiles").update({ name: obj.name, role: obj.role, customer_id: obj.customerId, phone: obj.phone, active: obj.active }).eq("id", obj.id);
      if (error) throw error; return obj;
    }
    const { error } = await this.sb.from(t).upsert({ id: obj.id, customer_id: obj.customerId || null, data: obj });
    if (error) throw error; return obj;
  },
  async refresh(t) {
    if (this.mode !== "supabase") return;
    const { data, error } = await this.sb.from(t).select("data"); if (error) throw error;
    this.cache[t] = (data || []).map(r => r.data);
  },
  async del(t, id) {
    this.cache[t] = this.list(t).filter(x => x.id !== id);
    if (this.mode === "demo") { this.save(); return; }
    const { error } = await this.sb.from(t).delete().eq("id", id); if (error) throw error;
  },
  /* Supabase */
  async loadAll() {
    if (this.mode !== "supabase") return;
    for (const t of BM.TABLES) {
      if (t === "users") {
        const { data, error } = await this.sb.from("profiles").select("*");
        if (error) throw error;
        this.cache.users = (data || []).map(p => ({ id: p.id, name: p.name, role: p.role, customerId: p.customer_id, phone: p.phone, active: p.active }));
      } else {
        const { data, error } = await this.sb.from(t).select("data");
        if (error) throw error;
        this.cache[t] = (data || []).map(r => r.data);
      }
    }
    this.migrate();
  },
  async signIn(email, password) {
    const { error } = await this.sb.auth.signInWithPassword({ email, password }); if (error) throw error;
    return this.session();
  },
  async signUp(email, password, name, phone) {
    const { data, error } = await this.sb.auth.signUp({ email, password, options: { data: { name, phone } } }); if (error) throw error;
    return data;
  },
  async session() {
    const { data } = await this.sb.auth.getSession(); if (!data.session) return null;
    const uid = data.session.user.id;
    const { data: p } = await this.sb.from("profiles").select("*").eq("id", uid).maybeSingle();
    if (!p) return null;
    return { id: p.id, name: p.name, role: p.role, customerId: p.customer_id, phone: p.phone, active: p.active };
  },
  async signOut() { if (this.sb) await this.sb.auth.signOut(); }
};
})();
