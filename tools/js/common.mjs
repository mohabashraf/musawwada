// Shared page behaviour: Arabic/English toggle, contact CTAs from config.js, data-track hooks.
import { CONFIG } from "../config.js";
import { isLinkedInConfigured, isWhatsAppConfigured, track, whatsappUrl } from "./contact.mjs";

const html = document.documentElement;
const tool = document.body.dataset.tool || "home";
let resultSummary = ""; // counts only; set by tool pages after a run

export const lang = () => (html.lang === "en" ? "en" : "ar");

function storage(key, value) {
  try {
    if (value === undefined) return localStorage.getItem(key);
    localStorage.setItem(key, value); // remembers the language choice only
  } catch {
    return null;
  }
  return null;
}

export function setLang(l) {
  html.lang = l;
  html.dir = l === "en" ? "ltr" : "rtl";
  const t = document.body.dataset[`title${l === "en" ? "En" : "Ar"}`];
  if (t) document.title = t;
  updateCtas();
  document.dispatchEvent(new CustomEvent("langchange", { detail: l }));
}

/** Tool pages call this after a run; the visitor still opts in with a checkbox. */
export function setResultSummary(summary) {
  resultSummary = summary || "";
  document.querySelectorAll("[data-summary-opt]").forEach((el) => {
    el.hidden = !resultSummary;
  });
  document.querySelectorAll("[data-summary-preview]").forEach((el) => {
    el.textContent = resultSummary;
  });
  updateCtas();
}

function includeSummary() {
  const box = document.querySelector("[data-summary-opt] input[type=checkbox]");
  return Boolean(box?.checked && resultSummary);
}

export function updateCtas() {
  const waOk = isWhatsAppConfigured(CONFIG.WHATSAPP_NUMBER);
  const liOk = isLinkedInConfigured(CONFIG.LINKEDIN_URL);
  document.querySelectorAll('[data-cta="whatsapp"]').forEach((a) => {
    a.hidden = !waOk;
    if (waOk) {
      a.href = whatsappUrl(CONFIG.WHATSAPP_NUMBER, {
        tool: a.dataset.tool || tool,
        lang: lang(),
        summary: includeSummary() ? resultSummary : "",
        contact: {
          name: document.querySelector("[data-contact-name]")?.value,
          phone: document.querySelector("[data-contact-phone]")?.value,
        },
      });
    }
  });
  document.querySelectorAll('[data-cta="linkedin"]').forEach((a) => {
    a.hidden = !liOk;
    if (liOk) a.href = CONFIG.LINKEDIN_URL;
  });
  document.querySelectorAll("[data-cta-missing]").forEach((el) => {
    el.hidden = waOk || liOk;
  });
}

document.addEventListener("click", (e) => {
  const el = e.target.closest?.("[data-track]");
  if (el) track(el.dataset.track, { tool, lang: lang() });
});
document.addEventListener("change", (e) => {
  if (e.target.closest?.("[data-summary-opt]")) updateCtas();
});
document.addEventListener("input", (e) => {
  if (e.target.matches?.("[data-contact-name], [data-contact-phone]")) updateCtas();
});
document.querySelector(".lang-toggle")?.addEventListener("click", () => {
  const next = lang() === "ar" ? "en" : "ar";
  storage("tools-lang", next);
  setLang(next);
});

// musawwada-web: the route (/ or /en/) decides the language, not a stored toggle.
setLang(html.lang === "en" ? "en" : "ar");
setResultSummary("");
track("page_view", { tool });
