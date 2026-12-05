// Mudad / WPS checker page: read files locally, map columns, run the tested Python rule engine
// (src/wps_check, shipped in py/) inside the browser with Pyodide, render the findings.
import { SCHEMAS, autoMap, buildCanonicalCsv, missingFields, parseCsv } from "./csv.mjs";
import { summarizeWps, track } from "./contact.mjs";
import { lang, setResultSummary } from "./common.mjs";
import { bi, h, loadScript, stackLabels } from "./dom.mjs";

const PYODIDE_URL = "https://cdn.jsdelivr.net/pyodide/v0.27.7/full/";
const XLSX_SRC = "https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js";
const XLSX_SRI = "sha384-vtjasyidUo0kW94K5MXDXntzOJpQgBKXmE7e2Ga4LG0skTTLeBi97eFAXsqewJjw";
const PY_FILES = ["wps_bridge.py", "wps_check/__init__.py", "wps_check/models.py", "wps_check/rules.py",
  "wps_check/engine.py", "wps_check/loaders.py"];
const KINDS = ["mudad", "qiwa", "gosi"];
const KIND_LABEL = {
  mudad: ["ملف مُدد", "Mudad file"],
  qiwa: ["عقود قوى", "Qiwa contracts"],
  gosi: ["أجور التأمينات", "GOSI wages"],
};
const SAMPLE_FILES = { mudad: "samples/mudad_wps.csv", qiwa: "samples/qiwa_contracts.csv", gosi: "samples/gosi_wages.csv" };

const state = { mudad: null, qiwa: null, gosi: null }; // { name, rows, mapping }
const $ = (sel) => document.querySelector(sel);
const statusEl = $("#status");
const setStatus = (ar, en, cls = "") => {
  statusEl.className = `status ${cls}`;
  statusEl.replaceChildren(...bi(ar, en));
};

// ------------------------------------------------------------------ reading files (locally)
function decodeText(buf) {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(buf);
  } catch {
    return new TextDecoder("windows-1256").decode(buf); // older Arabic Excel CSV exports
  }
}

async function readRows(file) {
  const buf = await file.arrayBuffer();
  if (/\.xlsx?$/i.test(file.name)) {
    setStatus("جارٍ تحميل قارئ Excel…", "Loading the Excel reader…");
    await loadScript(XLSX_SRC, XLSX_SRI);
    const wb = window.XLSX.read(buf, { type: "array" });
    const sheet = wb.Sheets[wb.SheetNames[0]];
    return window.XLSX.utils
      .sheet_to_json(sheet, { header: 1, raw: false, defval: "" })
      .map((r) => r.map((c) => String(c)))
      .filter((r) => r.some((c) => c.trim() !== ""));
  }
  return parseCsv(decodeText(buf));
}

async function setFile(kind, name, rows) {
  if (!rows.length) throw new Error("empty");
  state[kind] = { name, rows, mapping: autoMap(rows[0], SCHEMAS[kind]) };
  renderMapping();
}

// ------------------------------------------------------------------ column mapping UI
function renderMapping({ status = true } = {}) {
  const body = $("#mapping-body");
  body.replaceChildren();
  for (const kind of KINDS) {
    const f = state[kind];
    if (!f) continue;
    const header = f.rows[0];
    const used = new Set(Object.values(f.mapping).filter((v) => v !== null));
    const dropped = header.filter((_, i) => !used.has(i));
    const rows = SCHEMAS[kind].fields.map((field) => {
      const sel = h("select", { "data-kind": kind, "data-field": field.name, "aria-label": field.name },
        h("option", { value: "" }, lang() === "en" ? "— not in file —" : "— غير موجود —"),
        header.map((col, i) => h("option", { value: String(i), selected: f.mapping[field.name] === i }, col || `#${i + 1}`)));
      sel.addEventListener("change", () => {
        f.mapping[field.name] = sel.value === "" ? null : Number(sel.value);
        renderMapping();
      });
      return h("tr", {}, h("td", {}, field.name), h("td", {}, sel));
    });
    const missing = missingFields(f.mapping, SCHEMAS[kind]);
    // musawwada-web fix: Element.append(null) inserts the text "null"; drop the empty slots.
    body.append(...[
      h("h3", {}, bi(...KIND_LABEL[kind]), h("span", { class: "muted small" }, ` — ${f.name} (${f.rows.length - 1})`)),
      h("div", { class: "table-wrap" }, h("table", { class: "map-table" }, h("tbody", {}, rows))),
      missing.length
        ? h("p", { class: "error small" }, bi(`أعمدة مطلوبة غير مختارة: ${missing.join("، ")}`, `Required columns not chosen: ${missing.join(", ")}`))
        : null,
      dropped.length
        ? h("p", { class: "muted small" }, bi(`لن تُستخدم (تبقى على جهازك): ${dropped.join("، ")}`, `Not used (stay on your device): ${dropped.join(", ")}`))
        : null,
    ].filter(Boolean));
  }
  $("#mapping").hidden = !KINDS.some((k) => state[k]);
  const ready = KINDS.every((k) => state[k] && !missingFields(state[k].mapping, SCHEMAS[k]).length);
  $("#run").disabled = !ready;
  if (!status) return;
  if (!KINDS.every((k) => state[k])) {
    const left = KINDS.filter((k) => !state[k]);
    setStatus(`بقي اختيار: ${left.map((k) => KIND_LABEL[k][0]).join("، ")}`, `Still to choose: ${left.map((k) => KIND_LABEL[k][1]).join(", ")}`);
  } else if (ready) setStatus("جاهز للفحص.", "Ready to check.");
  else setStatus("أكمل مطابقة الأعمدة المطلوبة.", "Complete the required column matches.");
}

// ------------------------------------------------------------------ Python in the browser
// musawwada-web fix: Pyodide's runtime (Emscripten _tzset_js) reads the time-zone name with
// date.toLocaleTimeString(undefined, ...). In an Arabic browser (ar, ar-SA) that name is Arabic
// text and CPython then fails at start-up ("init_fs_encoding: ... can't find encoding"), so the
// checker never ran for Arabic-language visitors. Default that call to an English locale; calls
// that pass a locale are unchanged.
const toLocaleTimeString = Date.prototype.toLocaleTimeString;
Date.prototype.toLocaleTimeString = function (locales, options) {
  return toLocaleTimeString.call(this, locales ?? "en-US", options);
};

let pyReady = null;
function loadPython() {
  pyReady ??= (async () => {
    setStatus("جارٍ تحميل بيئة Python داخل المتصفح (مرة واحدة)…", "Loading Python in your browser (once)…");
    const { loadPyodide } = await import(`${PYODIDE_URL}pyodide.mjs`);
    const py = await loadPyodide({ indexURL: PYODIDE_URL });
    await py.loadPackage(["pydantic"]);
    py.FS.mkdirTree("/home/pyodide/wps_check");
    for (const f of PY_FILES) {
      const res = await fetch(`py/${f}`);
      if (!res.ok) throw new Error(`py/${f}: ${res.status}`);
      py.FS.writeFile(`/home/pyodide/${f}`, await res.text());
    }
    py.runPython("import sys\nif '/home/pyodide' not in sys.path: sys.path.insert(0, '/home/pyodide')\nimport wps_bridge");
    return py;
  })();
  pyReady.catch(() => {
    pyReady = null;
  });
  return pyReady;
}

async function run() {
  $("#run").disabled = true;
  try {
    const csv = Object.fromEntries(KINDS.map((k) => [k, buildCanonicalCsv(state[k].rows, state[k].mapping, SCHEMAS[k])]));
    const py = await loadPython();
    setStatus("جارٍ الفحص…", "Checking…");
    const fn = py.globals.get("wps_bridge").check_csv_texts_json;
    const result = JSON.parse(fn(csv.mudad, csv.qiwa, csv.gosi));
    fn.destroy?.();
    renderResult(result);
    track("tool_run", { tool: "wps", ok: result.ok, findings: result.total ?? null });
  } catch (err) {
    console.error(err);
    setStatus("تعذّر تشغيل الفحص. تحقّق من اتصال الإنترنت لتحميل بيئة Python ثم أعد المحاولة.",
      "The check could not run. Check your connection (needed to load Python) and try again.", "error");
  } finally {
    $("#run").disabled = false;
  }
}

// ------------------------------------------------------------------ results
const BASIS_CLASS = { official: "", secondary: "muted", unverified: "muted" };

function renderResult(r) {
  const out = $("#results");
  out.hidden = false;
  if (!r.ok) {
    setStatus("الملفات تحتاج تصحيحاً قبل الفحص.", "The files need fixing before the check.", "error");
    setResultSummary("");
    out.replaceChildren(h("div", { class: "card" },
      h("h2", {}, bi("مشكلات في الملفات", "Problems in the files")),
      r.errors.map((e) => [
        h("h3", {}, bi(...KIND_LABEL[e.file])),
        h("ul", { class: "ltr small" }, e.problems.slice(0, 50).map((p) => h("li", {}, p))),
      ]),
      h("p", { class: "muted small" }, bi(
        "القيم المقبولة: الجنسية SA أو NON_SA، الحالة active/terminated (قوى) أو active/inactive (التأمينات)، التوثيق true/false، المبالغ أرقام موجبة بخانتين عشريتين كحد أقصى، والمعرّف حروف وأرقام إنجليزية.",
        "Accepted values: nationality SA or NON_SA, status active/terminated (Qiwa) or active/inactive (GOSI), documented true/false, amounts non-negative with at most 2 decimals, ids in Latin letters/digits.")),
    ));
    return;
  }
  setStatus(r.total ? "اكتمل الفحص." : "اكتمل الفحص: لا توجد ملاحظات.", r.total ? "Check complete." : "Check complete: no findings.");
  setResultSummary(summarizeWps(r, lang()));
  document.addEventListener("langchange", () => setResultSummary(summarizeWps(r, lang())), { once: true });

  const tiles = h("div", { class: "tiles" },
    h("div", { class: "tile" }, h("b", {}, r.employees_checked), bi("موظفون فُحصوا", "employees checked")),
    h("div", { class: "tile" }, h("b", {}, r.total), bi("ملاحظات", "findings")),
    h("div", { class: "tile" }, h("b", {}, r.employees_affected), bi("موظفون متأثرون", "employees affected")),
    r.counts_by_severity.map((s) => h("div", { class: "tile" }, h("b", { class: `sev-${s.severity}` }, s.count), bi(s.label_ar, s.label_en))),
  );

  const rules = h("table", {},
    h("thead", {}, h("tr", {}, h("th", {}, "#"), h("th", {}, bi("القاعدة", "Rule")), h("th", {}, bi("المصدر", "Basis")), h("th", {}, bi("العدد", "Count")))),
    h("tbody", {}, r.rules.map((x) => h("tr", {},
      h("td", {}, x.rule_id),
      h("td", {}, bi(x.title_ar, x.title_en)),
      h("td", { class: BASIS_CLASS[x.basis] }, bi(x.basis_ar, x.basis_en)),
      h("td", { class: "num" }, x.count)))));

  const findings = h("table", { id: "findings" },
    h("thead", {}, h("tr", {},
      h("th", {}, bi("الخطورة", "Severity")), h("th", {}, bi("الموظف", "Employee")), h("th", {}, "#"),
      h("th", {}, bi("الملاحظة وخطوات التصحيح", "Finding and fix steps")))),
    h("tbody", {}, r.findings.map((f) => h("tr", {},
      h("td", { class: `sev sev-${f.severity}` }, bi(f.severity_ar, f.severity_en)),
      h("td", { class: "ltr" }, f.row_id),
      h("td", {}, f.rule_id),
      h("td", {},
        bi(f.explanation_ar, f.explanation_en, "div"),
        h("ol", { class: "fix", lang: "ar" }, f.fix_ar.map((s) => h("li", {}, s))),
        h("ol", { class: "fix", lang: "en" }, f.fix_en.map((s) => h("li", {}, s))))))));

  out.replaceChildren(
    h("div", { class: "card" }, h("h2", {}, bi("٣. النتيجة", "3. Result")), tiles,
      r.has_blockers ? h("p", { class: "error" }, bi("يوجد سجل حرج قد يُرفض عند الرفع.", "There is a critical record that may be rejected on upload.")) : null),
    h("div", { class: "card" }, h("h2", {}, bi("القواعد", "Rules")), h("div", { class: "table-wrap" }, stackLabels(rules))),
    r.findings.length ? h("div", { class: "card" }, h("h2", {}, bi("الملاحظات", "Findings")), h("div", { class: "table-wrap" }, stackLabels(findings))) : null,
  );
}

// ------------------------------------------------------------------ wiring
for (const input of document.querySelectorAll('input[type=file][data-kind]')) {
  input.addEventListener("change", async () => {
    const file = input.files?.[0];
    if (!file) return;
    try {
      await setFile(input.dataset.kind, file.name, await readRows(file));
      track("file_selected", { tool: "wps", kind: input.dataset.kind });
    } catch (err) {
      console.error(err);
      setStatus(`تعذّرت قراءة الملف ${file.name}.`, `Could not read ${file.name}.`, "error");
    }
  });
}

$("#use-samples").addEventListener("click", async () => {
  for (const kind of KINDS) {
    const res = await fetch(SAMPLE_FILES[kind]); // same-origin GET of the synthetic sample
    await setFile(kind, SAMPLE_FILES[kind].split("/").pop(), parseCsv(await res.text()));
  }
  run();
});
$("#run").addEventListener("click", run);
document.addEventListener("langchange", () => {
  if (KINDS.some((k) => state[k])) renderMapping({ status: false });
});
