/*
 * Shared behaviour for all landing pages. No third-party code.
 * 1. Builds WhatsApp / email links from config.js.
 * 2. Arabic / English toggle.
 * 3. CTA click hook: every element with [data-track] pushes an event to
 *    window.dataLayer and calls gtag() if a Google tag is added later.
 */
(function () {
  var cfg = window.LANDING_CONFIG || {};
  var html = document.documentElement;
  var page = document.body.getAttribute("data-page") || "unknown";

  function lang() { return html.getAttribute("lang") === "en" ? "en" : "ar"; }

  function updateLinks() {
    var l = lang();
    document.querySelectorAll('[data-cta="whatsapp"]').forEach(function (a) {
      var msg = a.getAttribute("data-msg-" + l) || a.getAttribute("data-msg-ar") || "";
      a.href = "https://wa.me/" + encodeURIComponent(cfg.whatsapp || "") + "?text=" + encodeURIComponent(msg);
    });
    document.querySelectorAll('[data-cta="email"]').forEach(function (a) {
      if (!cfg.email || cfg.email === "EMAIL_PLACEHOLDER") { a.hidden = true; return; }
      a.hidden = false;
      var subject = a.getAttribute("data-subject-" + l) || a.getAttribute("data-subject-ar") || "";
      a.href = "mailto:" + cfg.email + "?subject=" + encodeURIComponent(subject);
    });
  }

  function setLang(l) {
    html.setAttribute("lang", l);
    html.setAttribute("dir", l === "en" ? "ltr" : "rtl");
    var t = document.querySelector("[data-title-" + l + "]");
    if (t) document.title = t.getAttribute("data-title-" + l);
    updateLinks();
  }

  var toggle = document.querySelector(".lang-toggle");
  if (toggle) {
    toggle.addEventListener("click", function () {
      var next = lang() === "ar" ? "en" : "ar";
      setLang(next);
      track("lang_toggle", { language: next });
    });
  }

  function track(name, extra) {
    var data = { event: name, page_id: page, language: lang() };
    if (extra) for (var k in extra) data[k] = extra[k];
    window.dataLayer = window.dataLayer || [];
    window.dataLayer.push(data);
    if (typeof window.gtag === "function") {
      window.gtag("event", name, { page_id: page, language: data.language });
    }
  }

  document.addEventListener("click", function (e) {
    var el = e.target.closest ? e.target.closest("[data-track]") : null;
    if (el) track(el.getAttribute("data-track"));
  });

  if (/^20X+$/.test(cfg.whatsapp || "")) {
    console.warn("landing: WhatsApp number is still the placeholder - edit config.js before publishing.");
  }

  updateLinks();
})();
