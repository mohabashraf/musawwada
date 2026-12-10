// Contact CTA (WhatsApp prefilled message) and privacy-friendly event hooks.
//
// No backend, no cookies, no third-party trackers. The optional "result summary" sent with a
// WhatsApp message carries counts only - never row ids, amounts, names or file contents - and
// the visitor sees and sends the message themselves.

const TOOL_NAMES = {
  wps: { ar: "فحص ملف مُدد / حماية الأجور قبل الرفع", en: "Mudad / WPS pre-upload checker" },
  zatca: { ar: "قارئ رمز QR لفواتير الزكاة والضريبة (ZATCA)", en: "ZATCA invoice QR reader" },
  aci: { ar: "فحص مستندات الاستيراد قبل ACI", en: "ACI import documents pre-check" },
  foodcost: { ar: "حاسبة تكلفة الطبق وتسعير المنيو", en: "Food cost & menu pricing calculator" },
  cod: { ar: "مراجعة تحصيل شركة الشحن", en: "COD courier remittance checker" },
  etimad: { ar: "مسودة العرض الفني لمنافسات اعتماد", en: "Etimad technical-offer draft" },
  home: { ar: "الأدوات المجانية", en: "free tools" },
};

export function isWhatsAppConfigured(number) {
  return typeof number === "string" && /^\d{8,15}$/.test(number);
}

export function isLinkedInConfigured(url) {
  return typeof url === "string" && /^https:\/\/(www\.)?linkedin\.com\/in\/[A-Za-z0-9_%-]+\/?$/.test(url);
}

export function buildMessage(tool, lang, summary = "", contact = {}) {
  const name = (TOOL_NAMES[tool] ?? TOOL_NAMES.home)[lang === "en" ? "en" : "ar"];
  let msg =
    lang === "en"
      ? `Hello, I tried the free tool "${name}" and would like to talk.`
      : `مرحباً، جرّبت الأداة المجانية «${name}» وأرغب بالتواصل.`;
  if (summary) msg += lang === "en" ? `\nResult summary (counts only): ${summary}` : `\nملخص النتيجة (أعداد فقط): ${summary}`;
  // optional name / WhatsApp number the visitor typed themselves (never stored, only put in their own message)
  const who = String(contact.name ?? "").trim().slice(0, 80);
  const phone = String(contact.phone ?? "").replace(/[^\d+ ]/g, "").trim().slice(0, 20);
  if (who) msg += lang === "en" ? `\nName: ${who}` : `\nالاسم: ${who}`;
  if (phone) msg += lang === "en" ? `\nWhatsApp: ${phone}` : `\nواتساب: ${phone}`;
  return msg;
}

export function whatsappUrl(number, { tool, lang, summary, contact } = {}) {
  return `https://wa.me/${number}?text=${encodeURIComponent(buildMessage(tool, lang, summary, contact))}`;
}

/** Counts-only summary of a wps_bridge result. */
export function summarizeWps(result, lang) {
  const parts = result.counts_by_severity
    .filter((s) => s.count > 0)
    .map((s) => `${lang === "en" ? s.label_en : s.label_ar} ${s.count}`);
  const sev = parts.length ? ` (${parts.join(lang === "en" ? ", " : "، ")})` : "";
  return lang === "en"
    ? `${result.employees_checked} employees checked, ${result.total} findings on ${result.employees_affected} employees${sev}`
    : `فُحص ${result.employees_checked} موظفاً، ${result.total} ملاحظة على ${result.employees_affected} موظفين${sev}`;
}

/** Counts-only summary of draft bills. */
export function summarizeZatca(bills, lang) {
  const review = bills.filter((b) => b.needsReview.length).length;
  const ok = bills.length - review;
  return lang === "en"
    ? `${bills.length} invoices read, ${ok} ok, ${review} need review`
    : `قُرئت ${bills.length} فاتورة، ${ok} سليمة، ${review} تحتاج مراجعة`;
}

/**
 * Analytics hook - intentionally a no-op. Elements carry data-track="event" attributes and
 * pages call track() at key steps (tool_run, cta_click, sample_download...). Nothing is sent
 * or stored. To count visits later, plug a cookie-less, self-hosted counter in here only.
 * For local debugging, events are kept in memory on window.__toolsEvents when it exists.
 */
export function track(event, props = {}) {
  const sink = globalThis.window?.__toolsEvents;
  if (Array.isArray(sink)) sink.push({ event, ...props });
}
