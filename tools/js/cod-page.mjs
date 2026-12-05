// COD / courier remittance check page: read the two CSVs locally (file or paste), map columns,
// match by order id with cod-core.mjs, render what is owed with an aging view. Plus the
// refused-order cost calculator.
import { parseCsv } from "./csv.mjs";
import {
  AGING, ISSUES, ORDER_FIELDS, SETTLE_FIELDS, autoMapColumns, extractRows, flaggedToCsv, missingColumns, money,
  reconcile, refusalCost, sampleCsv, summarizeCod,
} from "./cod-core.mjs";
import { track } from "./contact.mjs";
import { lang, setResultSummary } from "./common.mjs";
import { bi, downloadText, h, stackLabels } from "./dom.mjs";

const $ = (sel) => document.querySelector(sel);
const statusEl = $("#status");
const setStatus = (ar, en, cls = "") => {
  statusEl.className = `status ${cls}`;
  statusEl.replaceChildren(...bi(ar, en));
};
const FIELDS = { orders: ORDER_FIELDS, courier: SETTLE_FIELDS };
const LABEL = { orders: ["ملف طلباتك", "Your orders file"], courier: ["كشف شركة الشحن", "Courier settlement"] };
const files = { orders: null, courier: null }; // { rows, mapping }
let last = null;

const fmt = (n, d = 2) => (n === null || n === undefined || Number.isNaN(n) ? "—" : Number(n).toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d }));
const amt = (n) => h("bdi", { class: "ltr" }, fmt(n));
const cur = () => $("#cod-currency").value;

function decodeText(buf) {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(buf);
  } catch {
    return new TextDecoder("windows-1256").decode(buf); // older Arabic Excel CSV exports
  }
}

function setText(kind, text) {
  const rows = parseCsv(text);
  if (rows.length < 2) {
    files[kind] = null;
  } else {
    const prev = files[kind];
    const sameHeader = prev && prev.rows[0].join("\u0001") === rows[0].join("\u0001");
    files[kind] = { rows, mapping: sameHeader ? prev.mapping : autoMapColumns(rows[0], FIELDS[kind]) };
  }
  renderMapping();
}

// ------------------------------------------------------------------ column mapping UI
function renderMapping() {
  const blocks = [];
  for (const kind of ["orders", "courier"]) {
    const f = files[kind];
    const info = $(`[data-rows-for="${kind}"]`);
    if (info) info.replaceChildren(...(f ? bi(`${f.rows.length - 1} صف`, `${f.rows.length - 1} rows`) : []));
    if (!f) continue;
    const header = f.rows[0];
    const rows = FIELDS[kind].map((field) => {
      const sel = h("select", { "data-map": `${kind}:${field.name}`, "aria-label": field[lang()] },
        h("option", { value: "" }, lang() === "en" ? "— not in file —" : "— مش موجود —"),
        header.map((col, i) => h("option", { value: String(i), selected: f.mapping[field.name] === i }, col || `#${i + 1}`)));
      sel.addEventListener("change", () => {
        f.mapping[field.name] = sel.value === "" ? null : Number(sel.value);
        renderMapping();
      });
      return h("tr", {}, h("td", {}, bi(field.ar, field.en), field.required ? h("span", { class: "error" }, " *") : null), h("td", {}, sel));
    });
    const missing = missingColumns(f.mapping, FIELDS[kind]);
    blocks.push(h("div", { class: "cod-map" },
      h("h3", {}, bi(LABEL[kind][0], LABEL[kind][1])),
      h("div", { class: "table-wrap" }, h("table", { class: "map-table" }, h("tbody", {}, rows))),
      missing.length ? h("p", { class: "small error mt-2" }, bi("اختار عمود لكل خانة عليها *", "Pick a column for every field marked *")) : null));
  }
  $("#mapping").hidden = !blocks.length;
  $("#mapping-body").replaceChildren(...blocks);
  const ready = ["orders", "courier"].every((k) => files[k] && !missingColumns(files[k].mapping, FIELDS[k]).length);
  $("#run").disabled = !ready;
}

// ------------------------------------------------------------------ results
const STATUS = { delivered: ["اتسلم", "Delivered"], returned: ["مرتجع", "Returned"], other: ["لسه / أخرى", "Pending / other"] };

function render(r) {
  const t = r.totals;
  $("#results").hidden = false;
  $("#tiles").replaceChildren(
    h("div", { class: "tile" }, h("b", {}, t.orders), bi("طلب اتراجع", "orders checked")),
    h("div", { class: "tile" }, h("b", { class: t.flagged ? "sev-4" : "st-ok" }, t.flagged), bi("محتاج متابعة", "need follow-up")),
    h("div", { class: "tile cod-owed" }, h("b", { class: t.owed > 0 ? "sev-4" : "st-ok" }, amt(t.owed)), bi(`مستحق لك (${cur()})`, `owed to you (${cur()})`)));

  const maxAmt = Math.max(...Object.values(r.aging).map((b) => b.amount), 0);
  $("#aging").replaceChildren(...AGING.filter((b) => b.id !== "unknown" || r.aging.unknown.count).map((b) => {
    const v = r.aging[b.id];
    const w = maxAmt > 0 ? Math.round((v.amount / maxAmt) * 100) : 0;
    return h("div", { class: `cod-age${b.id === "d31" ? " cod-age-old" : ""}` },
      h("span", { class: "cod-age-label" }, bi(b.ar, b.en)),
      h("span", { class: "cod-age-bar", "aria-hidden": "true" }, h("span", { class: `cod-w-${Math.round(w / 5) * 5}` })),
      h("span", { class: "cod-age-val" }, amt(v.amount), " ", h("span", { class: "small muted" }, bi(`(${v.count} طلب)`, `(${v.count} ${v.count === 1 ? "order" : "orders"})`))));
  }));

  $("#by-issue").replaceChildren(...Object.entries(r.byIssue).filter(([, v]) => v.count).map(([k, v]) => h("li", { class: `cod-issue sev-b${ISSUES[k].sev}` },
    h("span", {}, bi(ISSUES[k].ar, ISSUES[k].en)),
    h("span", { class: "cod-issue-n" }, bi(`${v.count} طلب`, `${v.count} ${v.count === 1 ? "order" : "orders"}`), k !== "not_in_orders" && v.amount ? [" · ", amt(v.amount)] : null))));

  const head = h("thead", {}, h("tr", {},
    h("th", {}, bi("رقم الطلب", "Order")),
    h("th", {}, bi("الحالة", "Status")),
    h("th", {}, bi("التحصيل", "COD")),
    h("th", {}, bi("المحصّل / الرسوم / المحوَّل", "Collected / fees / remitted")),
    h("th", {}, bi("المستحق", "Owed")),
    h("th", {}, bi("أيام من التسليم", "Days since delivery")),
    h("th", {}, bi("الملاحظة", "Issue"))));
  const body = h("tbody", {}, r.flagged.map((x) => h("tr", {},
    h("td", { class: "num" }, h("bdi", {}, x.id)),
    h("td", {}, bi(...STATUS[x.status])),
    h("td", { class: "num" }, amt(x.cod)),
    h("td", { class: "num" }, x.collected === null ? bi("مش في الكشف", "not in file") : [amt(x.collected), " / ", amt(x.fees), " / ", amt(x.remitted)]),
    h("td", { class: "num sev-4" }, amt(x.owed)),
    h("td", { class: `num${x.days > 30 ? " sev-3" : ""}` }, x.days ?? "—"),
    h("td", {}, x.issues.flatMap((k, i) => [i ? h("br") : null, h("span", { class: `sev sev-${ISSUES[k].sev}` }, bi(ISSUES[k].ar, ISSUES[k].en))])))));
  $("#flagged").replaceChildren(head, body);
  stackLabels($("#flagged"));
  $("#flagged-wrap").hidden = !r.flagged.length;
  $("#clean").hidden = Boolean(r.flagged.length);
  $("#unknown").hidden = !r.notInOrders.length;
  $("#unknown").replaceChildren(...bi(
    `${r.notInOrders.length} طلب في كشف شركة الشحن مش موجود في ملف طلباتك (أول واحد: ${r.notInOrders[0] ?? ""}). اتأكد إن الملفين لنفس الفترة.`,
    `${r.notInOrders.length} order(s) in the courier file are not in your orders file (first: ${r.notInOrders[0] ?? ""}). Check both files cover the same period.`));
  setResultSummary(summarizeCod(r, lang()));
}

function run() {
  const rate = money($("#rate").value);
  const returnFee = money($("#return-fee").value);
  const orders = extractRows(files.orders.rows, files.orders.mapping, ORDER_FIELDS);
  const settle = extractRows(files.courier.rows, files.courier.mapping, SETTLE_FIELDS);
  last = reconcile(orders, settle, { rate, returnFee, today: Date.now() });
  if (!last.totals.orders) {
    setStatus("مفيش أرقام طلبات في ملف الطلبات. راجع اختيار عمود «رقم الطلب».", "No order ids found in the orders file. Check the “Order ID” column.", "error");
    $("#results").hidden = true;
    return;
  }
  setStatus(
    `اتطابق ${last.totals.matched} من ${last.totals.orders} طلب مع كشف شركة الشحن، داخل متصفحك.${rate === null ? " اكتب سعر الشحن المتفق عليه علشان نكشف الرسوم الزيادة." : ""}`,
    `Matched ${last.totals.matched} of ${last.totals.orders} orders with the courier file, inside your browser.${rate === null ? " Enter your agreed shipping rate to catch extra fees." : ""}`);
  render(last);
  track("tool_run", { tool: "cod", flagged: last.totals.flagged });
  $("#results").focus({ preventScroll: true });
  $("#results").scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
}

// ------------------------------------------------------------------ refused-order calculator
function refusal() {
  const v = (id) => money($(id).value);
  const r = refusalCost({ orders: v("#rf-orders") ?? 0, refusalPct: v("#rf-pct") ?? 0, outbound: v("#rf-out") ?? 0, inbound: v("#rf-back"), extra: v("#rf-extra") ?? 0 });
  const c = cur();
  $("#rf-result").replaceChildren(
    h("div", { class: "tile" }, h("b", {}, fmt(r.refused, 0)), bi("طلب مرفوض في الشهر", "refused orders a month")),
    h("div", { class: "tile" }, h("b", { class: r.monthly ? "sev-4" : "" }, amt(r.monthly)), bi(`خسارة في الشهر (${c})`, `lost a month (${c})`)),
    h("div", { class: "tile" }, h("b", { class: r.yearly ? "sev-4" : "" }, amt(r.yearly)), bi(`في السنة (${c})`, `a year (${c})`)),
    h("div", { class: "tile" }, h("b", {}, r.perDelivered === null ? "—" : amt(r.perDelivered)), bi("بتتحمّلها كل أوردر اتسلم", "carried by each delivered order")));
}

// ------------------------------------------------------------------ events
for (const kind of ["orders", "courier"]) {
  const ta = $(`#paste-${kind}`);
  ta.addEventListener("input", () => setText(kind, ta.value));
  $(`#file-${kind}`).addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    ta.value = decodeText(await file.arrayBuffer());
    setText(kind, ta.value);
  });
}
$("#run").addEventListener("click", run);
$("#use-samples").addEventListener("click", () => {
  const s = sampleCsv();
  $("#paste-orders").value = s.orders;
  $("#paste-courier").value = s.courier;
  files.orders = null;
  files.courier = null;
  setText("orders", s.orders);
  setText("courier", s.courier);
  $("#rate").value = "35";
  $("#return-fee").value = "";
  run();
});
$("#dl-sample").addEventListener("click", () => {
  const s = sampleCsv();
  downloadText("orders_sample.csv", `﻿${s.orders}`);
  setTimeout(() => downloadText("courier_settlement_sample.csv", `﻿${s.courier}`), 400);
});
$("#download").addEventListener("click", () => {
  if (last) downloadText(`courier_followup_${new Date().toISOString().slice(0, 10)}.csv`, `﻿${flaggedToCsv(last, lang())}`);
});
$("#clear").addEventListener("click", () => {
  for (const k of ["orders", "courier"]) {
    files[k] = null;
    $(`#paste-${k}`).value = "";
    $(`#file-${k}`).value = "";
  }
  last = null;
  $("#results").hidden = true;
  renderMapping();
  setStatus("", "");
  setResultSummary("");
});
$("#refusal").addEventListener("input", refusal);
$("#cod-currency").addEventListener("change", () => {
  refusal();
  if (last) render(last);
});
document.addEventListener("langchange", () => {
  renderMapping();
  if (last) render(last);
});
renderMapping();
refusal();
