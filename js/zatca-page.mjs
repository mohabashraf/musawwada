// ZATCA QR reader page: decode QR codes from images / PDF pages / camera in the browser (jsQR,
// pdf.js), parse the TLV payload with zatca-core.mjs, show draft bills, download CSV.
import {
  LABELS, billFromPayload, billStatus, billsToCsv, decodePayload, flagDuplicates, unreadableBill,
} from "./zatca-core.mjs";
import { summarizeZatca, track } from "./contact.mjs";
import { lang, setResultSummary } from "./common.mjs";
import { bi, downloadText, h, loadScript, stackLabels } from "./dom.mjs";

const JSQR_SRC = "https://cdn.jsdelivr.net/npm/jsqr@1.4.0/dist/jsQR.js";
const JSQR_SRI = "sha384-b5Ya4Bq3qCyz39m2ISh+4DxjAIljdeFwK/BsXLuj9gugaNwAcj/ia15fxNZL9Nlx";
const PDFJS = "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/";
const SAMPLES = ["receipt_01.png", "receipt_02.png", "receipt_03.png", "receipt_broken_invalid_fields.png"];
const MAX_SIDE = 2000;

const $ = (sel) => document.querySelector(sel);
const statusEl = $("#status");
const setStatus = (ar, en, cls = "") => {
  statusEl.className = `status ${cls}`;
  statusEl.replaceChildren(...bi(ar, en));
};

let entries = []; // { bill, payload }

// ------------------------------------------------------------------ QR from pixels
async function qrFromCanvas(canvas) {
  await loadScript(JSQR_SRC, JSQR_SRI);
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const hit = window.jsQR(img.data, img.width, img.height, { inversionAttempts: "attemptBoth" });
  return hit ? hit.data : null;
}

function canvasFor(w, h0) {
  const scale = Math.min(1, MAX_SIDE / Math.max(w, h0));
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(w * scale));
  c.height = Math.max(1, Math.round(h0 * scale));
  return c;
}

async function canvasesFromImage(file) {
  const bmp = await createImageBitmap(file);
  const c = canvasFor(bmp.width, bmp.height);
  c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close?.();
  return [{ label: file.name, canvas: c }];
}

let pdfjs = null;
async function loadPdfJs() {
  if (!pdfjs) {
    pdfjs = await import(`${PDFJS}pdf.min.mjs`);
    // Workers must be same-origin: run pdf.js's worker from a local blob copy.
    const src = await (await fetch(`${PDFJS}pdf.worker.min.mjs`)).text();
    pdfjs.GlobalWorkerOptions.workerSrc = URL.createObjectURL(new Blob([src], { type: "text/javascript" }));
  }
  return pdfjs;
}

async function canvasesFromPdf(file) {
  const lib = await loadPdfJs();
  const doc = await lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false }).promise;
  const out = [];
  for (let p = 1; p <= Math.min(doc.numPages, 50); p++) {
    const page = await doc.getPage(p);
    const vp0 = page.getViewport({ scale: 1 });
    const scale = Math.min(3, MAX_SIDE / Math.max(vp0.width, vp0.height));
    const vp = page.getViewport({ scale });
    const c = document.createElement("canvas");
    c.width = Math.ceil(vp.width);
    c.height = Math.ceil(vp.height);
    await page.render({ canvasContext: c.getContext("2d"), viewport: vp }).promise;
    out.push({ label: doc.numPages > 1 ? `${file.name} p.${p}` : file.name, canvas: c });
  }
  await doc.destroy();
  return out;
}

async function addFiles(files) {
  const list = [...files];
  for (let i = 0; i < list.length; i++) {
    const file = list[i];
    setStatus(`جارٍ قراءة ${i + 1} من ${list.length}…`, `Reading ${i + 1} of ${list.length}…`);
    try {
      const isPdf = file.type === "application/pdf" || /\.pdf$/i.test(file.name);
      const pages = isPdf ? await canvasesFromPdf(file) : await canvasesFromImage(file);
      for (const { label, canvas } of pages) addPayload(await qrFromCanvas(canvas), label);
    } catch (err) {
      console.error(err);
      entries.push({ bill: unreadableBill(file.name, "unreadable_qr", "file could not be read"), payload: null });
    }
  }
  track("tool_run", { tool: "zatca", files: list.length });
  render();
}

function addPayload(payload, source) {
  const bill = payload === null ? unreadableBill(source, "no_qr_found", "no QR code found") : billFromPayload(payload, source);
  entries.push({ bill, payload });
}

// ------------------------------------------------------------------ rendering
function issueList(codes) {
  return codes.length
    ? h("ul", { class: "small" }, codes.map((c) => h("li", {}, bi(LABELS[c]?.ar ?? c, LABELS[c]?.en ?? c))))
    : h("span", { class: "st-ok" }, "✓");
}

function phaseNote(payload) {
  if (!payload) return null;
  try {
    const d = decodePayload(payload);
    const tags = [6, 7, 8, 9].filter((t) => d.fields[{ 6: "invoice_hash", 7: "signature", 8: "public_key", 9: "certificate_signature" }[t]]);
    return tags.length
      ? h("div", { class: "muted small" }, bi(`المرحلة 2: الحقول ${tags.join("، ")} موجودة (لا يُتحقق من التوقيع)`, `Phase 2: tags ${tags.join(", ")} present (signature not verified)`))
      : h("div", { class: "muted small" }, bi("المرحلة 1 (الحقول 1–5)", "Phase 1 (tags 1–5)"));
  } catch {
    return null;
  }
}

function render() {
  const bills = flagDuplicates(entries.map((e) => e.bill));
  $("#results").hidden = bills.length === 0;
  $("#tiles").replaceChildren(
    h("div", { class: "tile" }, h("b", {}, bills.length), bi("فواتير", "invoices")),
    h("div", { class: "tile" }, h("b", { class: "st-ok" }, bills.filter((b) => billStatus(b) === "ok").length), bi("سليمة", "ok")),
    h("div", { class: "tile" }, h("b", { class: "st-review" }, bills.filter((b) => billStatus(b) !== "ok").length), bi("تحتاج مراجعة", "need review")),
  );
  const head = h("thead", {}, h("tr", {}, [
    ["الملف", "File"], ["الحالة", "Status"], ["المورد (1)", "Supplier (1)"], ["الرقم الضريبي (2)", "VAT no. (2)"],
    ["التاريخ (3)", "Date (3)"], ["الصافي", "Net"], ["الضريبة (5)", "VAT (5)"], ["الإجمالي (4)", "Total (4)"],
    ["النسبة %", "Rate %"], ["ملاحظات", "Notes"],
  ].map(([ar, en]) => h("th", {}, bi(ar, en)))));
  const body = h("tbody", {}, bills.map((b, i) => h("tr", {},
    h("td", { class: "small" }, b.source, phaseNote(entries[i].payload)),
    h("td", {}, billStatus(b) === "ok" ? h("span", { class: "st-ok" }, bi("سليمة", "ok")) : h("span", { class: "st-review" }, bi("مراجعة", "review"))),
    h("td", {}, b.supplierName ?? "—"),
    h("td", { class: "num" }, b.supplierVatNumber ?? "—"),
    h("td", { class: "num" }, b.invoiceDate ?? b.invoiceTimestamp ?? "—"),
    h("td", { class: "num" }, b.net ?? "—"),
    h("td", { class: "num" }, b.vat ?? "—"),
    h("td", { class: "num" }, b.total ?? "—"),
    h("td", { class: "num" }, b.vatRatePct ?? "—"),
    h("td", {}, issueList(b.needsReview)))));
  $("#bills").replaceChildren(head, body);
  stackLabels($("#bills"));
  setStatus(bills.length ? "تمت القراءة داخل متصفحك." : "", bills.length ? "Read inside your browser." : "");
  setResultSummary(bills.length ? summarizeZatca(bills, lang()) : "");
}

// ------------------------------------------------------------------ camera (local only)
let stream = null;
let scanning = false;
async function startCamera() {
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false });
  } catch {
    setStatus("تعذّر فتح الكاميرا. استخدم خيار «التقط صورة» بدلاً منه.", "Could not open the camera. Use “take a photo” instead.", "error");
    return;
  }
  const video = $("#cam");
  video.srcObject = stream;
  video.hidden = false;
  $("#cam-stop").hidden = false;
  await video.play();
  scanning = true;
  setStatus("وجّه الكاميرا إلى رمز QR…", "Point the camera at the QR code…");
  const seen = new Set(entries.map((e) => e.payload));
  const tick = async () => {
    if (!scanning) return;
    if (video.videoWidth) {
      const c = canvasFor(video.videoWidth, video.videoHeight);
      c.getContext("2d").drawImage(video, 0, 0, c.width, c.height);
      const payload = await qrFromCanvas(c);
      if (payload && !seen.has(payload)) {
        seen.add(payload);
        addPayload(payload, `camera ${new Date().toLocaleTimeString("en-GB")}`);
        render();
        navigator.vibrate?.(80);
      }
    }
    setTimeout(tick, 300);
  };
  tick();
}
function stopCamera() {
  scanning = false;
  stream?.getTracks().forEach((t) => t.stop());
  stream = null;
  $("#cam").hidden = true;
  $("#cam-stop").hidden = true;
}

// ------------------------------------------------------------------ wiring
$("#files").addEventListener("change", (e) => addFiles(e.target.files).finally(() => { e.target.value = ""; }));
$("#capture").addEventListener("change", (e) => addFiles(e.target.files).finally(() => { e.target.value = ""; }));
$("#cam-start").addEventListener("click", startCamera);
$("#cam-stop").addEventListener("click", stopCamera);
$("#use-samples").addEventListener("click", async () => {
  const files = [];
  for (const name of SAMPLES) {
    const blob = await (await fetch(`samples/${name}`)).blob(); // same-origin GET of a fictional sample
    files.push(new File([blob], name, { type: blob.type || "image/png" }));
  }
  addFiles(files);
});
$("#download").addEventListener("click", () => {
  const bills = flagDuplicates(entries.map((e) => e.bill));
  downloadText(`draft_bills_${new Date().toISOString().slice(0, 10)}.csv`, `﻿${billsToCsv(bills)}`); // BOM: Excel shows Arabic
});
$("#clear").addEventListener("click", () => {
  entries = [];
  render();
});
document.addEventListener("langchange", () => {
  if (entries.length) render();
});
