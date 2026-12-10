// Egypt ACI pre-check page: read the typed fields, cross-check them with aci-core.mjs, render
// findings grouped by who must fix them, a field x document matrix, and copyable fix lists.
import { DOCS, DOC_LABELS, FIXERS, SAMPLE, checkShipment, fixListFor, summarizeAci } from "./aci-core.mjs";
import { track } from "./contact.mjs";
import { lang, setResultSummary } from "./common.mjs";
import { bi, h, stackLabels } from "./dom.mjs";

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => [...document.querySelectorAll(sel)];
const statusEl = $("#status");
const setStatus = (ar, en, cls = "") => {
  statusEl.className = `status ${cls}`;
  statusEl.replaceChildren(...bi(ar, en));
};
let last = null;

function readInput() {
  const docs = {};
  for (const el of $$("input[data-doc]")) (docs[el.dataset.doc] ??= {})[el.dataset.field] = el.value;
  return {
    mode: $('input[name="mode"]:checked')?.value ?? "sea",
    originProof: $("#originProof").value,
    wantEuRelief: $("#wantEuRelief").checked,
    docs,
  };
}

function fill(data) {
  for (const el of $$("input[data-doc]")) el.value = data.docs?.[el.dataset.doc]?.[el.dataset.field] ?? "";
  for (const r of $$('input[name="mode"]')) r.checked = r.value === (data.mode ?? "sea");
  $("#originProof").value = data.originProof ?? "none";
  $("#wantEuRelief").checked = Boolean(data.wantEuRelief);
  updateCounts();
}

function updateCounts() {
  for (const d of DOCS) {
    const inputs = $$(`input[data-doc="${d}"]`);
    const n = inputs.filter((i) => i.value.trim()).length;
    const el = $(`[data-count-for="${d}"]`);
    if (el) el.replaceChildren(...bi(`${n} من ${inputs.length}`, `${n} of ${inputs.length}`));
  }
}

const SEV = {
  error: { cls: "sev sev-4", ar: "لازم يتصلح", en: "Must fix" },
  warn: { cls: "sev sev-2", ar: "راجعه", en: "Review" },
  info: { cls: "sev sev-1", ar: "معلومة", en: "Note" },
};

async function copy(text, btn) {
  try {
    await navigator.clipboard.writeText(text);
    btn.replaceChildren(...bi("تم النسخ ✓", "Copied ✓"));
  } catch {
    window.prompt("Copy:", text);
  }
}

function fixerBlock(result, fixer) {
  const items = result.findings.filter((f) => f.fixer === fixer);
  if (!items.length) return null;
  // suppliers and forwarders are usually abroad: their copy-ready list is in English
  const copyLang = fixer === "importer" ? lang() : "en";
  const list = fixListFor(result, fixer, copyLang);
  const head = fixer === "importer" ? "" : copyLang === "en" ? "Hello, before shipping please correct the following on the documents for our shipment to Egypt (ACI/CargoX):\n" : "";
  const btn = list
    ? h("button", { type: "button", class: "btn btn-sm border-base-300 bg-base-100", "data-track": `aci_copy_${fixer}` },
      bi(fixer === "importer" ? "انسخ القائمة" : "انسخ رسالة بالإنجليزي للطرف ده", fixer === "importer" ? "Copy list" : "Copy message (English)"))
    : null;
  btn?.addEventListener("click", () => copy(head + list, btn));
  return h("div", { class: "aci-fixer" },
    h("div", { class: "aci-fixer-head" },
      h("h3", {}, bi(`يصلحه: ${FIXERS[fixer].ar}`, `To fix: ${FIXERS[fixer].en}`)),
      btn),
    h("ul", { class: "aci-findings" }, items.map((f) => h("li", { class: `aci-f aci-f-${f.severity}` },
      h("span", { class: SEV[f.severity].cls }, bi(SEV[f.severity].ar, SEV[f.severity].en)),
      h("span", {}, bi(f.text.ar, f.text.en),
        f.values.length === 2 && f.values[0] ? h("span", { class: "aci-vals" }, h("bdi", {}, f.values[0]), " ≠ ", h("bdi", {}, f.values[1])) : null)))));
}

function docHeader(d, mode) {
  const l = d === "bl" && mode === "air" ? DOC_LABELS.awb : DOC_LABELS[d];
  return h("th", {}, bi(l.ar, l.en));
}

function render(result) {
  const { counts } = result;
  $("#results").hidden = false;
  $("#tiles").replaceChildren(
    h("div", { class: "tile" }, h("b", {}, counts.fields), bi("حقل اتقارن", "fields compared")),
    h("div", { class: "tile" }, h("b", { class: counts.errors ? "sev-4" : "st-ok" }, counts.errors), bi("لازم يتصلح", "must fix")),
    h("div", { class: "tile" }, h("b", { class: counts.warnings ? "sev-2" : "st-ok" }, counts.warnings), bi("راجعه", "to review")),
  );
  const blocks = ["supplier", "forwarder", "importer"].map((f) => fixerBlock(result, f)).filter(Boolean);
  $("#by-fixer").replaceChildren(...(blocks.length ? blocks : [h("p", { class: "aci-clean" },
    bi("مفيش اختلافات في البيانات اللي كتبتها. راجع قائمة «قبل ما المورد يشحن» تحت.", "No mismatches in what you typed. Go through the “before your supplier ships” list below."))]));

  const head = h("thead", {}, h("tr", {}, h("th", {}, bi("الحقل", "Field")), DOCS.map((d) => docHeader(d, result.mode))));
  const body = h("tbody", {}, result.matrix.map(({ field, cells }) => h("tr", {},
    h("td", { class: "aci-fname" }, bi(field.ar, field.en)),
    DOCS.map((d) => {
      const c = cells[d];
      if (!c) return h("td", { class: "aci-na" }, h("span", { "aria-label": "n/a" }, "·"));
      const mark = { ok: "✓ ", bad: "✗ ", warn: "! ", empty: "" }[c.status];
      return h("td", { class: `aci-c aci-c-${c.status}` }, c.raw ? [mark, h("bdi", {}, c.raw)] : "—");
    }))));
  $("#matrix").replaceChildren(head, body);
  stackLabels($("#matrix"));
  setResultSummary(summarizeAci(result, lang()));
}

function run() {
  const input = readInput();
  const filled = Object.values(input.docs).reduce((n, d) => n + Object.values(d).filter((v) => v.trim()).length, 0);
  if (filled < 2) {
    setStatus("اكتب بيانات مستندين على الأقل علشان نقارنهم.", "Fill in at least two documents so there is something to compare.", "error");
    return;
  }
  last = checkShipment(input);
  setStatus("تم الفحص داخل متصفحك.", "Checked inside your browser.");
  render(last);
  track("tool_run", { tool: "aci", findings: last.findings.length });
  $("#results").focus({ preventScroll: true });
  $("#results").scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
}

$("#run").addEventListener("click", run);
$("#use-samples").addEventListener("click", () => {
  fill(SAMPLE);
  for (const d of $$("details[data-doc-panel]")) d.open = true;
  run();
});
$("#clear").addEventListener("click", () => {
  fill({ docs: {}, mode: "sea", originProof: "none", wantEuRelief: false });
  last = null;
  $("#results").hidden = true;
  setStatus("", "");
  setResultSummary("");
});
document.addEventListener("input", (e) => {
  if (e.target.matches?.("input[data-doc]")) updateCounts();
});
document.addEventListener("langchange", () => {
  if (last) render(last);
});
updateCounts();
