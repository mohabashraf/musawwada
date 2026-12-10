// "Upload or paste" page: file picker with client-side checks, live paste count + preview (DOM APIs only),
// then JSON -> /presign and direct multipart POST of each file to S3.
const form = document.getElementById("send-form");
const area = document.getElementById("send-data");
const count = document.getElementById("send-count");
const wrap = document.getElementById("send-preview-wrap");
const table = document.getElementById("send-preview");
const btn = document.getElementById("send-btn");
const drop = document.getElementById("send-drop");
const picker = document.getElementById("send-files");
const list = document.getElementById("send-file-list");
const fileErr = document.getElementById("send-file-err");
const $ = (id) => document.getElementById(id);
const ar = form.dataset.lang === "ar";

const EXTS = ["pdf", "doc", "docx", "xls", "xlsx", "csv", "txt", "jpg", "jpeg", "png", "zip"];
const MAX_FILES = 5, MAX_FILE = 10 * 1024 * 1024, MAX_ZIP = 5 * 1024 * 1024 * 1024, MAX_TOTAL = MAX_ZIP;
const limitFor = (n) => (ext(n) === "zip" ? MAX_ZIP : MAX_FILE);
let files = [];

const fmtSize = (n) => (n >= 1073741824 ? (n / 1073741824).toFixed(2) + " GB" : n >= 1048576 ? (n / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round(n / 1024)) + " KB");
const ext = (n) => (n.includes(".") ? n.split(".").pop().toLowerCase() : "");

function showFileErr(msg) { fileErr.textContent = msg; fileErr.hidden = !msg; }

function renderFiles() {
  list.replaceChildren();
  files.forEach((f, i) => {
    const li = document.createElement("li");
    li.className = "flex items-center justify-between gap-3 rounded-lg bg-base-200 px-3 py-2";
    const label = document.createElement("span");
    label.dir = "auto";
    label.textContent = `${f.name} (${fmtSize(f.size)})`;
    const rm = document.createElement("button");
    rm.type = "button";
    rm.className = "btn btn-xs";
    rm.textContent = ar ? "إزالة" : "Remove";
    rm.addEventListener("click", () => { files.splice(i, 1); showFileErr(""); renderFiles(); });
    li.append(label, rm);
    list.append(li);
  });
}

function addFiles(incoming) {
  showFileErr("");
  for (const f of incoming) {
    let msg = "";
    if (!EXTS.includes(ext(f.name))) msg = ar ? `نوع الملف غير مدعوم: ${f.name}` : `File type not supported: ${f.name}`;
    else if (f.size < 1) msg = ar ? `الملف فارغ: ${f.name}` : `Empty file: ${f.name}`;
    else if (f.size > limitFor(f.name)) msg = ext(f.name) === "zip" ? (ar ? `ملف الزيب أكبر من ٥ جيجا: ${f.name}` : `Zip is over 5 GB: ${f.name}`) : (ar ? `الملف أكبر من ١٠ ميجا: ${f.name}` : `File is over 10 MB: ${f.name}`);
    else if (files.length >= MAX_FILES) msg = ar ? "الحد الأقصى ٥ ملفات" : "At most 5 files";
    else if (files.reduce((s, x) => s + x.size, 0) + f.size > MAX_TOTAL) msg = ar ? "الحجم الإجمالي أكبر من ٥ جيجا" : "Total size is over 5 GB";
    if (msg) { showFileErr(msg); continue; }
    files.push(f);
  }
  renderFiles();
}

picker.addEventListener("change", () => { addFiles([...picker.files]); picker.value = ""; });
for (const ev of ["dragenter", "dragover"]) drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add("border-primary"); });
for (const ev of ["dragleave", "drop"]) drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove("border-primary"); });
drop.addEventListener("drop", (e) => addFiles([...(e.dataTransfer?.files || [])]));

function renderPreview() {
  count.textContent = String(area.value.length);
  const lines = area.value.split(/\r?\n/).filter((l) => l.trim() !== "");
  const rows = lines.slice(0, 10).map((l) => l.split("\t"));
  table.replaceChildren();
  if (!rows.some((r) => r.length > 1)) { wrap.hidden = true; return; }
  const tbody = document.createElement("tbody");
  for (const r of rows) {
    const tr = document.createElement("tr");
    for (const cell of r) {
      const td = document.createElement("td");
      td.className = "border-b border-base-300 px-3 py-1.5 whitespace-nowrap";
      td.textContent = cell.slice(0, 200);
      tr.append(td);
    }
    tbody.append(tr);
  }
  table.append(tbody);
  wrap.hidden = false;
}
area.addEventListener("input", renderPreview);

form.addEventListener("submit", async (ev) => {
  ev.preventDefault();
  for (const id of ["send-invalid", "send-ok", "send-err"]) $(id).hidden = true;
  const f = form.elements;
  const contact = f.contact.value.trim();
  const note = area.value.slice(0, 200000);
  if (!contact || (!files.length && !note.trim()) || !f.agree.checked) { $("send-invalid").hidden = false; return; }
  btn.disabled = true;
  const btnLabel = btn.textContent;
  const base = form.dataset.uploadUrl.replace(/\/+$/, "");
  try {
    const res = await fetch(`${base}/presign`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: f.name.value.trim(),
        company: f.company.value.trim(),
        contact,
        kind: f.kind.value,
        note,
        agree: "yes",
        files: files.map((x) => ({ name: x.name, size: x.size, type: x.type || "application/octet-stream" })),
      }),
    });
    const j = await res.json().catch(() => ({}));
    if (!res.ok || !j.ok || !Array.isArray(j.uploads) || j.uploads.length !== files.length) throw new Error("presign failed");
    for (let i = 0; i < files.length; i++) {
      const fd = new FormData();
      for (const [k, v] of Object.entries(j.uploads[i].fields)) fd.append(k, v);
      fd.append("file", files[i]); // must be the last field
      const okUp = await new Promise((resolve) => {
        const x = new XMLHttpRequest();
        x.open("POST", j.uploads[i].url);
        x.upload.onprogress = (e) => {
          if (!e.lengthComputable) return;
          const pct = Math.floor((e.loaded / e.total) * 100);
          btn.textContent = (ar ? "جاري الرفع " : "Uploading ") + `${i + 1}/${files.length} · ${pct}%`;
        };
        x.onload = () => resolve(x.status >= 200 && x.status < 300);
        x.onerror = () => resolve(false);
        x.send(fd);
      });
      if (!okUp) throw new Error("upload failed");
    }
    $("send-ok").hidden = false;
    area.value = "";
    files = [];
    renderFiles();
    renderPreview();
  } catch {
    $("send-err").hidden = false;
  } finally {
    btn.disabled = false;
    btn.textContent = btnLabel;
  }
});
