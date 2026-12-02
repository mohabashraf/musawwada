// Tiny DOM helpers. Text always goes in via textContent (file contents are never parsed as HTML).

export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined || v === false) continue;
    if (k === "class") el.className = v;
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const c of children.flat()) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

/** Arabic + English pair; CSS shows the one matching <html lang>. */
export const bi = (ar, en, tag = "span") => [h(tag, { lang: "ar" }, ar), h(tag, { lang: "en" }, en)];

/** Load a classic script once, pinned with Subresource Integrity. */
const loaded = new Map();
export function loadScript(src, integrity) {
  if (!loaded.has(src)) {
    loaded.set(
      src,
      new Promise((resolve, reject) => {
        const s = document.createElement("script");
        s.src = src;
        s.integrity = integrity;
        s.crossOrigin = "anonymous";
        s.onload = resolve;
        s.onerror = () => reject(new Error(`could not load ${src}`));
        document.head.append(s);
      }),
    );
  }
  return loaded.get(src);
}

export function downloadText(filename, text, type = "text/csv;charset=utf-8") {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = h("a", { href: url, download: filename });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Copy each column's Arabic/English header onto its cells (used by the stacked phone layout). */
export function stackLabels(table) {
  table.classList.add("stack");
  const ths = [...table.querySelectorAll("thead th")];
  for (const tr of table.querySelectorAll("tbody tr")) {
    [...tr.children].forEach((td, i) => {
      const th = ths[i];
      if (!th) return;
      td.dataset.labelAr = th.querySelector("[lang=ar]")?.textContent ?? th.textContent;
      td.dataset.labelEn = th.querySelector("[lang=en]")?.textContent ?? th.textContent;
    });
  }
  return table;
}
