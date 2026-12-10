// Online store COD / courier remittance check: pure matching logic (no DOM). Used by cod-page.mjs
// and tests/unit/cod-core.test.mjs.
//
// Your orders file is the master list. Each order is matched by order id to the courier's
// settlement rows (several rows for one order are added up). What you should have received for a
// delivered order = COD amount - the fee you agreed (or the fee charged, if lower); what you are
// owed = that - what was remitted. Returned orders should carry the agreed return fee once.
import { asciiDigits, parseNumber } from "./aci-core.mjs";

export const ORDER_FIELDS = [
  { name: "order_id", required: true, ar: "رقم الطلب", en: "Order ID" },
  { name: "cod_amount", required: true, ar: "مبلغ التحصيل (COD)", en: "COD amount" },
  { name: "status", required: true, ar: "حالة الطلب", en: "Status" },
  { name: "delivered_date", required: false, ar: "تاريخ التسليم (اختياري)", en: "Delivery date (optional)" },
];

export const SETTLE_FIELDS = [
  { name: "order_id", required: true, ar: "رقم الطلب", en: "Order ID" },
  { name: "collected", required: true, ar: "المبلغ المحصّل", en: "Collected" },
  { name: "fees", required: true, ar: "الرسوم / مصاريف الشحن", en: "Fees" },
  { name: "remitted", required: true, ar: "المبلغ المحوَّل لك", en: "Remitted" },
  { name: "status", required: false, ar: "الحالة عند شركة الشحن (اختياري)", en: "Courier status (optional)" },
];

const SYNONYMS = {
  order_id: ["order id", "order", "order no", "order number", "order #", "order ref", "reference", "ref", "merchant reference",
    "رقم الطلب", "رقم الاوردر", "الطلب", "رقم الطلبية", "المرجع", "رقم المرجع"],
  cod_amount: ["cod", "cod amount", "amount", "total", "order total", "grand total", "collect amount",
    "مبلغ التحصيل", "قيمة التحصيل", "المبلغ", "الاجمالي", "اجمالي الطلب", "قيمة الطلب", "مبلغ الدفع عند الاستلام"],
  status: ["status", "order status", "shipment status", "delivery status", "الحالة", "حالة الطلب", "حالة الشحنة", "حالة التوصيل"],
  delivered_date: ["delivered date", "delivered at", "delivery date", "delivered on", "date", "تاريخ التسليم", "تاريخ التوصيل", "التاريخ"],
  collected: ["collected", "cod collected", "amount collected", "collected amount", "cod", "cod amount",
    "المحصل", "المبلغ المحصل", "التحصيل", "قيمة التحصيل", "مبلغ التحصيل"],
  fees: ["fees", "fee", "shipping fee", "shipping fees", "delivery fee", "charges", "shipping", "total fees",
    "الرسوم", "رسوم الشحن", "مصاريف الشحن", "تكلفة الشحن", "رسوم التوصيل"],
  remitted: ["remitted", "remittance", "paid", "payout", "net", "net paid", "net amount", "net payout", "transferred", "settled", "amount paid",
    "المحول", "المبلغ المحول", "صافي", "الصافي", "المدفوع", "المسدد", "مبلغ التحويل"],
};

const normHeader = (h) => asciiDigits(String(h ?? "")).trim().toLowerCase().replace(/[\s_\-]+/g, " ").replace(/[إأآ]/g, "ا").replace(/ة\b/g, "ه").replace(/ة/g, "ه");

/** { field: columnIndex | null }: exact field names, then synonyms; one column per field. */
export function autoMapColumns(header, fields) {
  const norm = header.map(normHeader);
  const used = new Set();
  const mapping = Object.fromEntries(fields.map((f) => [f.name, null]));
  const claim = (field, idx) => {
    if (idx >= 0 && !used.has(idx) && mapping[field] === null) {
      mapping[field] = idx;
      used.add(idx);
    }
  };
  for (const f of fields) claim(f.name, norm.indexOf(normHeader(f.name)));
  for (const f of fields) {
    for (const syn of SYNONYMS[f.name] ?? []) {
      if (mapping[f.name] !== null) break;
      claim(f.name, norm.findIndex((x, i) => x === normHeader(syn) && !used.has(i)));
    }
  }
  return mapping;
}

export const missingColumns = (mapping, fields) => fields.filter((f) => f.required && (mapping[f.name] === null || mapping[f.name] === undefined)).map((f) => f.name);

/** rows[0] is the header; returns objects with the mapped fields (raw strings). Blank rows dropped. */
export function extractRows(rows, mapping, fields) {
  const out = [];
  for (const r of rows.slice(1)) {
    const o = {};
    for (const f of fields) o[f.name] = mapping[f.name] == null ? "" : String(r[mapping[f.name]] ?? "").trim();
    if (Object.values(o).some((v) => v !== "")) out.push(o);
  }
  return out;
}

/** "#1001", " 1001 ", "١٠٠١" and "ORD-1001 " -> comparable keys. */
export const normId = (s) => asciiDigits(String(s ?? "")).trim().replace(/^#/, "").replace(/\s+/g, "").toUpperCase();

const STATUS = {
  delivered: ["delivered", "delivery", "completed", "complete", "paid", "cod collected", "collected", "success", "successful", "done",
    "تم التسليم", "تم التوصيل", "مسلم", "مسلمه", "تم الاستلام", "مكتمل", "تم", "تم التحصيل", "سلمت", "تسليم"],
  returned: ["returned", "return", "rto", "returned to origin", "return to origin", "returned to shipper", "refused", "rejected", "failed", "cancelled after dispatch",
    "مرتجع", "مرتجعه", "راجع", "رجع", "تم الارجاع", "ارجاع", "مرفوض", "رفض", "رفض الاستلام", "رفض العميل", "فشل التسليم", "لم يتم التسليم"],
};

export function normStatus(s) {
  const v = normHeader(s);
  if (!v) return "other";
  for (const [k, list] of Object.entries(STATUS)) if (list.some((x) => normHeader(x) === v)) return k;
  if (/return|rto|refus|reject|مرتجع|ارجاع|رفض|مرفوض/.test(v)) return "returned";
  if (/deliver|complet|تسليم|توصيل|مسلم/.test(v) && !/not|out for|لم|جاري|قيد/.test(v)) return "delivered";
  return "other";
}

export const money = (s) => {
  if (s === null || s === undefined || String(s).trim() === "") return null;
  return parseNumber(s);
};

/** 2026-11-28, 28/11/2026, 28-11-2026 (day first, as in Egypt and the Gulf), optional time -> UTC ms. */
export function parseDate(s) {
  const t = asciiDigits(String(s ?? "")).trim();
  let m = t.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (m) return Date.UTC(+m[1], +m[2] - 1, +m[3]);
  m = t.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/);
  if (m) return Date.UTC(+m[3], +m[2] - 1, +m[1]);
  return null;
}

export const AGING = [
  { id: "d0_7", max: 7, ar: "0–7 أيام", en: "0–7 days" },
  { id: "d8_14", max: 14, ar: "8–14 يوم", en: "8–14 days" },
  { id: "d15_30", max: 30, ar: "15–30 يوم", en: "15–30 days" },
  { id: "d31", max: Infinity, ar: "أكتر من 30 يوم", en: "Over 30 days" },
  { id: "unknown", max: null, ar: "بدون تاريخ", en: "No date" },
];

export function agingBucket(days) {
  if (days === null || days === undefined || Number.isNaN(days)) return "unknown";
  return AGING.find((b) => b.max !== null && days <= b.max).id;
}

export const ISSUES = {
  not_remitted: { sev: 4, ar: "اتسلم ومفيش تحويل", en: "Delivered, not remitted" },
  short_remitted: { sev: 3, ar: "اتحول أقل من المفروض", en: "Remitted short" },
  amount_mismatch: { sev: 3, ar: "المحصّل غير مبلغ الطلب", en: "Collected ≠ order COD" },
  fee_above_rate: { sev: 2, ar: "رسوم أعلى من سعرك المتفق عليه", en: "Fee above your agreed rate" },
  returned_double: { sev: 3, ar: "مرتجع اتحسب عليه شحن مرتين", en: "Returned, shipping charged twice" },
  not_in_orders: { sev: 1, ar: "في كشف الشحن ومش في طلباتك", en: "In the courier file, not in your orders" },
};

const TOL = 0.01;
const r2 = (n) => Math.round(n * 100) / 100;

/**
 * orders: [{order_id, cod_amount, status, delivered_date}], settlement: [{order_id, collected, fees, remitted, status}]
 * opts: { rate (agreed fee per delivered order), returnFee (agreed fee for a returned order; default = rate), today (ms) }
 */
export function reconcile(orders, settlement, opts = {}) {
  const rate = opts.rate ?? null;
  const returnFee = opts.returnFee ?? rate;
  const today = opts.today ?? Date.now();
  const byId = new Map();
  for (const s of settlement) {
    const id = normId(s.order_id);
    if (!id) continue;
    const g = byId.get(id) ?? { collected: 0, fees: 0, remitted: 0, rows: 0, feeRows: 0, maxFee: 0, status: "" };
    const fee = money(s.fees) ?? 0;
    g.collected += money(s.collected) ?? 0;
    g.fees += fee;
    g.remitted += money(s.remitted) ?? 0;
    g.rows += 1;
    if (fee > TOL) g.feeRows += 1;
    g.maxFee = Math.max(g.maxFee, fee);
    if (s.status) g.status = s.status;
    byId.set(id, g);
  }

  const seen = new Set();
  const rows = [];
  let skipped = 0;
  for (const o of orders) {
    const id = normId(o.order_id);
    const cod = money(o.cod_amount);
    if (!id || seen.has(id)) {
      if (id) skipped++;
      continue;
    }
    seen.add(id);
    const s = byId.get(id) ?? null;
    let status = normStatus(o.status);
    if (status === "other" && s?.status) status = normStatus(s.status);
    const date = parseDate(o.delivered_date);
    const days = date === null ? null : Math.max(0, Math.floor((today - date) / 86_400_000));
    const row = { id: String(o.order_id).trim(), status, cod: cod ?? 0, settled: Boolean(s), collected: s?.collected ?? null,
      fees: s?.fees ?? null, remitted: s?.remitted ?? null, days, issues: [], expected: null, owed: 0 };

    if (status === "delivered") {
      const fee = s ? (rate !== null ? Math.min(s.fees, rate) : s.fees) : (rate ?? 0);
      row.expected = r2((cod ?? 0) - fee);
      const remitted = s?.remitted ?? 0;
      if (!s || (remitted <= TOL && row.expected > TOL)) row.issues.push("not_remitted");
      if (s && cod !== null && Math.abs(s.collected - cod) > TOL) row.issues.push("amount_mismatch");
      if (s && rate !== null && s.fees > rate + TOL) row.issues.push("fee_above_rate");
      if (s && remitted > TOL && remitted < s.collected - s.fees - TOL) row.issues.push("short_remitted");
      row.owed = r2(Math.max(0, row.expected - remitted));
      if (row.owed > TOL && !row.issues.length) row.issues.push("short_remitted");
    } else if (status === "returned" && s) {
      // allowed = the agreed return fee; with no rate typed, a fee charged on more than one row counts once
      const allowed = returnFee !== null ? returnFee : s.maxFee;
      const over = r2(s.fees - allowed);
      if (over > TOL) {
        const twice = s.feeRows >= 2 || (rate !== null && rate > 0 && s.fees >= 2 * rate - TOL);
        row.issues.push(twice ? "returned_double" : "fee_above_rate");
        row.owed = over;
      }
    }
    rows.push(row);
  }

  const notInOrders = [...byId.keys()].filter((id) => !seen.has(id));
  const flagged = rows.filter((r) => r.issues.length);
  const byIssue = Object.fromEntries(Object.keys(ISSUES).map((k) => [k, { count: 0, amount: 0 }]));
  for (const r of flagged) for (const k of r.issues) byIssue[k].count += 1;
  // money is attributed once per order, to its first (most serious) issue
  for (const r of flagged) byIssue[r.issues[0]].amount = r2(byIssue[r.issues[0]].amount + r.owed);
  byIssue.not_in_orders.count = notInOrders.length;
  const aging = Object.fromEntries(AGING.map((b) => [b.id, { count: 0, amount: 0 }]));
  for (const r of flagged) {
    if (r.owed <= TOL) continue;
    const b = aging[agingBucket(r.days)];
    b.count += 1;
    b.amount = r2(b.amount + r.owed);
  }
  return {
    rows,
    flagged: flagged.sort((a, b) => b.owed - a.owed || ISSUES[b.issues[0]].sev - ISSUES[a.issues[0]].sev),
    notInOrders,
    byIssue,
    aging,
    totals: {
      orders: rows.length,
      delivered: rows.filter((r) => r.status === "delivered").length,
      returned: rows.filter((r) => r.status === "returned").length,
      other: rows.filter((r) => r.status === "other").length,
      matched: rows.filter((r) => r.settled).length,
      flagged: flagged.length,
      owed: r2(flagged.reduce((s, r) => s + r.owed, 0)),
      duplicateOrderRows: skipped,
    },
  };
}

/** Fake / refused COD orders: refused orders pay shipping out and back and earn nothing. */
export function refusalCost({ orders, refusalPct, outbound, inbound = null, extra = 0 }) {
  const o = Number(orders) || 0;
  const pct = Number(refusalPct) || 0;
  const out = Number(outbound) || 0;
  const back = inbound === null || inbound === undefined || inbound === "" ? out : Number(inbound) || 0;
  const refused = (o * pct) / 100;
  const perRefused = out + back + (Number(extra) || 0);
  const monthly = refused * perRefused;
  return { refused, perRefused, monthly, yearly: monthly * 12, perDelivered: o - refused > 0 ? monthly / (o - refused) : null };
}

const q = (s) => (/[",\r\n]/.test(String(s)) ? `"${String(s).replace(/"/g, '""')}"` : String(s));
const f2 = (n) => (n === null || n === undefined ? "" : r2(n).toFixed(2));
const STATUS_LABEL = { delivered: { ar: "اتسلم", en: "delivered" }, returned: { ar: "مرتجع", en: "returned" }, other: { ar: "أخرى", en: "other" } };

/** Flagged orders only, to send to the courier. */
export function flaggedToCsv(result, lang = "ar") {
  const en = lang === "en";
  const head = en
    ? ["order_id", "status", "cod_amount", "collected", "fees", "remitted", "expected", "owed", "days_since_delivery", "issues"]
    : ["رقم الطلب", "الحالة", "مبلغ التحصيل", "المحصّل", "الرسوم", "المحوَّل", "المفروض يوصلك", "المستحق", "أيام من التسليم", "الملاحظات"];
  const out = [head.map(q).join(",")];
  for (const r of result.flagged) {
    out.push([r.id, STATUS_LABEL[r.status][en ? "en" : "ar"], f2(r.cod), f2(r.collected), f2(r.fees), f2(r.remitted), f2(r.expected), f2(r.owed),
      r.days ?? "", r.issues.map((k) => ISSUES[k][en ? "en" : "ar"]).join(" | ")].map(q).join(","));
  }
  return out.join("\n") + "\n";
}

/** Counts only - no order ids, no amounts. */
export function summarizeCod(result, lang) {
  const t = result.totals;
  return lang === "en"
    ? `${t.orders} orders matched against the courier file, ${t.flagged} need follow-up`
    : `${t.orders} طلب اتطابق مع كشف شركة الشحن، ${t.flagged} محتاج متابعة`;
}

/** Example files, dated relative to `today` so the aging view always looks the same. */
export function sampleCsv(today = Date.now()) {
  const d = (n) => new Date(today - n * 86_400_000).toISOString().slice(0, 10);
  const orders = [
    ["رقم الطلب", "الاسم", "مبلغ التحصيل", "حالة الطلب", "تاريخ التسليم"],
    ["1001", "عميل 1", "350", "تم التسليم", d(40)],
    ["1002", "عميل 2", "520", "تم التسليم", d(35)],
    ["1003", "عميل 3", "275", "تم التسليم", d(21)],
    ["1004", "عميل 4", "410", "مرتجع", d(20)],
    ["1005", "عميل 5", "199", "تم التسليم", d(18)],
    ["1006", "عميل 6", "640", "تم التسليم", d(12)],
    ["1007", "عميل 7", "315", "مرتجع", d(10)],
    ["1008", "عميل 8", "450", "تم التسليم", d(9)],
    ["1009", "عميل 9", "230", "تم التسليم", d(5)],
    ["1010", "عميل 10", "380", "تم التسليم", d(3)],
    ["1011", "عميل 11", "295", "قيد التوصيل", ""],
    ["1012", "عميل 12", "505", "تم التسليم", d(2)],
  ];
  const courier = [
    ["Reference", "COD Collected", "Shipping Fee", "Net Paid", "Status"],
    ["1001", "350", "35", "315", "Delivered"],
    ["1002", "520", "35", "450", "Delivered"],
    ["1003", "275", "45", "230", "Delivered"],
    ["1004", "0", "35", "-35", "Returned"],
    ["1004", "0", "35", "-35", "Returned"],
    ["1005", "199", "35", "164", "Delivered"],
    ["1007", "0", "35", "-35", "Returned"],
    ["1008", "400", "35", "365", "Delivered"],
    ["1009", "230", "35", "195", "Delivered"],
    ["1010", "380", "35", "0", "Delivered"],
    ["1012", "505", "35", "470", "Delivered"],
    ["1099", "120", "35", "85", "Delivered"],
  ];
  const csv = (rows) => rows.map((r) => r.map(q).join(",")).join("\n") + "\n";
  return { orders: csv(orders), courier: csv(courier) };
}
