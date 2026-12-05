// Egypt ACI pre-check: pure comparison logic (no DOM), unit-tested in tests/unit/aci-core.test.mjs.
// The importer types the key fields of each document; we normalise and cross-check them and
// return findings with a plain-language fix and who should make it. Nothing leaves the browser.

export const DOCS = ["invoice", "bl", "pl", "coo", "aci"];

export const DOC_LABELS = {
  invoice: { ar: "الفاتورة التجارية", en: "Commercial invoice" },
  bl: { ar: "بوليصة الشحن", en: "Bill of lading" },
  awb: { ar: "بوليصة الشحن الجوي (AWB)", en: "Air waybill (AWB)" },
  pl: { ar: "قائمة التعبئة", en: "Packing list" },
  coo: { ar: "شهادة المنشأ / EUR.1", en: "Certificate of origin / EUR.1" },
  aci: { ar: "بيانات ACI على نافذة", en: "Nafeza ACI / ACID record" },
};

/** Who issues each document, so who must correct it. */
export const OWNER = { invoice: "supplier", pl: "supplier", coo: "supplier", bl: "forwarder", aci: "importer" };

export const FIXERS = {
  supplier: { ar: "المورد (المُصدِّر)", en: "Supplier (exporter)" },
  forwarder: { ar: "شركة الشحن / الوكيل الملاحي", en: "Forwarder / carrier" },
  importer: { ar: "أنت أو مستخلصك الجمركي", en: "You or your clearance broker" },
};

// kind: text | name | code | acid | taxid | number | money | country
export const FIELDS = [
  { key: "exporter", kind: "name", docs: ["invoice", "bl", "pl", "coo", "aci"], ar: "اسم المُصدِّر", en: "Exporter name" },
  { key: "importer", kind: "name", docs: ["invoice", "bl", "pl", "coo", "aci"], ar: "اسم المستورد", en: "Importer name" },
  { key: "taxId", kind: "taxid", docs: ["invoice", "bl", "pl", "aci"], ar: "الرقم الضريبي للمستورد", en: "Importer tax ID" },
  { key: "acid", kind: "acid", docs: ["invoice", "bl", "pl", "aci"], ar: "رقم ACID", en: "ACID number" },
  { key: "hs", kind: "code", docs: ["invoice", "coo", "aci"], ar: "البند الجمركي (HS)", en: "HS code(s)" },
  { key: "description", kind: "text", docs: ["invoice", "bl", "pl", "coo", "aci"], ar: "وصف البضاعة", en: "Goods description" },
  { key: "quantity", kind: "number", docs: ["invoice", "pl", "aci"], ar: "الكمية", en: "Quantity" },
  { key: "packages", kind: "number", docs: ["bl", "pl"], ar: "عدد الطرود", en: "Number of packages" },
  { key: "gross", kind: "weight", docs: ["bl", "pl", "coo", "aci"], ar: "الوزن القائم (كجم)", en: "Gross weight (kg)" },
  { key: "net", kind: "weight", docs: ["invoice", "pl", "aci"], ar: "الوزن الصافي (كجم)", en: "Net weight (kg)" },
  { key: "value", kind: "money", docs: ["invoice", "aci"], ar: "قيمة الفاتورة", en: "Invoice value" },
  { key: "currency", kind: "code3", docs: ["invoice", "aci"], ar: "العملة", en: "Currency" },
  { key: "pol", kind: "name", docs: ["invoice", "bl", "aci"], ar: "ميناء الشحن", en: "Port of loading" },
  { key: "pod", kind: "name", docs: ["invoice", "bl", "aci"], ar: "ميناء الوصول", en: "Port of discharge" },
  { key: "origin", kind: "country", docs: ["invoice", "coo", "aci"], ar: "بلد المنشأ", en: "Country of origin" },
];

// ------------------------------------------------------------------ normalisation
const AR_DIGITS = "٠١٢٣٤٥٦٧٨٩";
const FA_DIGITS = "۰۱۲۳۴۵۶۷۸۹";

/** Arabic-Indic and Persian digits → ASCII digits; Arabic decimal/thousands marks → . and , */
export function asciiDigits(s) {
  // mirrors common.ascii_digits: format characters (Cf: ZWSP, ZWJ, BOM, LRM/RLM/ALM, soft hyphen...) removed, every space kind -> one ASCII space,
  // Arabic/Persian digits and separators -> ASCII, dash variants -> "-" (U+2010/2011 are word hyphens, never a minus)
  return String(s ?? "")
    .replace(/\p{Cf}/gu, "")
    .replace(/[\t\n\v\f\r\x1c-\x1f\x85\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]/g, " ")
    .replace(/[٠-٩]/g, (d) => String(AR_DIGITS.indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String(FA_DIGITS.indexOf(d)))
    .replace(/[\u2212\u2013\u2012\uFE63\uFF0D]/g, "-")
    .replace(/٫/g, ".")
    .replace(/[٬،]/g, ",");
}

// NUMBER_GRAMMAR (jobkit docs/payout_recon/NUMBER_GRAMMAR.md): the same scanner/grammar as common.parse_number in the jobkit repo; shared tests keep them identical.
export const ISO_CODES = ["AED", "AFN", "ALL", "AMD", "ANG", "AOA", "ARS", "AUD", "AWG", "AZN", "BAM", "BBD", "BDT", "BGN", "BHD", "BIF", "BMD", "BND", "BOB", "BRL", "BSD", "BTN", "BWP", "BYN", "BYR", "BZD", "CAD", "CDF", "CHF", "CLP", "CNY", "COP", "CRC", "CUP", "CVE", "CZK", "DJF", "DKK", "DOP", "DZD", "EGP", "ERN", "ETB", "EUR", "FJD", "FKP", "GBP", "GEL", "GHS", "GIP", "GMD", "GNF", "GTQ", "GYD", "HKD", "HNL", "HRK", "HTG", "HUF", "IDR", "ILS", "INR", "IQD", "IRR", "ISK", "JMD", "JOD", "JPY", "KES", "KGS", "KHR", "KMF", "KPW", "KRW", "KWD", "KYD", "KZT", "LAK", "LBP", "LKR", "LRD", "LSL", "LYD", "MAD", "MDL", "MGA", "MKD", "MMK", "MNT", "MOP", "MRO", "MRU", "MUR", "MVR", "MWK", "MXN", "MYR", "MZN", "NAD", "NGN", "NIO", "NOK", "NPR", "NZD", "OMR", "PAB", "PEN", "PGK", "PHP", "PKR", "PLN", "PYG", "QAR", "RON", "RSD", "RUB", "RWF", "SAR", "SBD", "SCR", "SDG", "SEK", "SGD", "SHP", "SLE", "SLL", "SOS", "SRD", "SSP", "STD", "STN", "SVC", "SYP", "SZL", "THB", "TJS", "TMT", "TND", "TOP", "TRY", "TTD", "TWD", "TZS", "UAH", "UGX", "USD", "UYU", "UZS", "VED", "VEF", "VES", "VND", "VUV", "WST", "XAF", "XAG", "XAU", "XCD", "XOF", "XPD", "XPF", "XPT", "YER", "ZAR", "ZMW", "ZWL"];
export const CURRENCY_TOKENS = ["SAR", "SR", "S.R", "USD", "AED", "EGP", "LE", "L.E", "Rs", "£E", "EUR", "GBP", "KWD", "KD", "BHD", "BD", "QAR", "QR", "OMR", "RO", "JOD", "Dh", "Dhs", "dollar", "dollars", "euro", "riyal", "riyals", "dirham", "dirhams", "dinar", "dinars", "pound", "pounds", "lira", "ر.س", "ر.ق", "ر.ع", "ر.ي", "ريال", "ريالات", "درهم", "دراهم", "د.إ", "د.ا", "د.أ", "د.ك", "د.ب", "د.ل", "د.م", "د.ت", "د.ج", "د.ع", "دينار", "دنانير", "جنيه", "جنيهات", "ج.م", "ج.س", "جم", "ج", "ليرة", "ليره", "ل.س", "ل.ل", "ل.ت", "دولار", "دولارات", "يورو", "فلس", "فلوس", "هللة", "هلله", "قرش", "قروش", "سنت", "سعودي", "سعودية", "اماراتي", "اماراتية", "إماراتي", "إماراتية", "مصري", "مصرية", "كويتي", "كويتية", "قطري", "قطرية", "بحريني", "بحرينية", "عماني", "عمانية", "اردني", "أردني", "اردنية", "يمني", "عراقي", "سوري", "لبناني", "ليبي", "تونسي", "جزائري", "مغربي", "سوداني", "امريكي", "أمريكي", "اميركي", "$", "€", "£"];
const KNOWN = new Set(CURRENCY_TOKENS.map((x) => x.toLowerCase()));
const ISO = new Set(ISO_CODES);
const isLetter = (c) => /^\p{L}$/u.test(c);
const isDigit = (c) => c >= "0" && c <= "9";
const isSc = (c) => /^\p{Sc}$/u.test(c);
const isAlnum = (c) => /^[\p{L}\p{N}]$/u.test(c);

/** Tokens: SIGN PLUS OPEN CLOSE PCT NUM STRONG (currency-like) GENERIC (other letter word) OTHER; dotted abbreviations (ج.م. L.E. S.R. SAR.) are one token. */
function scan(cs) {
  const n = cs.length;
  const toks = [];
  let i = 0;
  while (i < n) {
    const ch = cs[i];
    if (ch === " ") { i++; continue; }
    if ("-+()".includes(ch)) { toks.push([{ "-": "SIGN", "+": "PLUS", "(": "OPEN", ")": "CLOSE" }[ch], i, i + 1, ch]); i++; continue; }
    if (ch === "%" || ch === "\u066a") { toks.push(["PCT", i, i + 1, ch]); i++; continue; }
    if (isDigit(ch) || (ch === "." && i + 1 < n && isDigit(cs[i + 1]) && !(i > 0 && isLetter(cs[i - 1])))) {
      let j = i + 1;
      if (ch === ".") { while (j < n && isDigit(cs[j])) j++; }
      else { while (j < n && ("0123456789.,".includes(cs[j]) || (cs[j] === " " && j + 1 < n && isDigit(cs[j + 1])))) j++; }
      toks.push(["NUM", i, j, cs.slice(i, j).join("")]);
      i = j;
      continue;
    }
    if (isLetter(ch)) {
      let j = i;
      while (j < n && (isLetter(cs[j]) || (cs[j] === "." && j + 1 < n && isLetter(cs[j + 1])))) j++;
      if (j < n && cs[j] === ".") j++;
      const sym = j < n && isSc(cs[j]);
      if (sym) j++;
      const w = cs.slice(i, j).join("");
      const body = sym ? w.slice(0, -1) : w.replace(/\.+$/, "");
      const core = body.replaceAll(".", "");
      const strong = sym || KNOWN.has(body.toLowerCase()) || KNOWN.has(core.toLowerCase()) || ISO.has(core); // listed tokens, ISO-4217 codes (uppercase) and curated Arabic words only
      toks.push([strong ? "STRONG" : "GENERIC", i, j, w]);
      i = j;
      continue;
    }
    if (isSc(ch)) {
      let k = i + 1;
      while (k < n && isLetter(cs[k])) k++;
      const j = k - i - 1 > 0 && k - i - 1 <= 3 ? k : i + 1; // "£E", "$US": a symbol directly followed by a SHORT letter run (1-3 letters) is one token
      toks.push(["STRONG", i, j, cs.slice(i, j).join("")]);
      i = j;
      continue;
    }
    toks.push(["OTHER", i, i + 1, ch]);
    i++;
  }
  return toks;
}

function numValue(token) {
  let t = token.replace(/ /g, "").replace(/[.,]+$/, "");
  const lastDot = t.lastIndexOf(".");
  const lastComma = t.lastIndexOf(",");
  if (lastDot >= 0 && lastComma >= 0) {
    const dec = lastDot > lastComma ? "." : ",";
    const thou = dec === "." ? "," : ".";
    t = t.split(thou).join("").replace(dec, ".");
  } else if (lastComma >= 0) {
    // "1,250" or "12,500,000" = thousands; "12,5" = decimal comma
    t = /^\d{1,3}(,\d{3})+$/.test(t) ? t.replace(/,/g, "") : t.replace(/,/g, ".");
  } else if ((t.match(/\./g) || []).length > 1) {
    t = t.replace(/\./g, ""); // "1.250.000"
  }
  const m = t.match(/^(?:\d+(?:\.\d*)?|\.\d+)/);
  return m ? Number.parseFloat(m[0]) : null;
}

export function parseNumber(s) {
  const cs = Array.from(asciiDigits(s));
  const toks = scan(cs);
  const nums = toks.map((x, k) => (x[0] === "NUM" ? k : -1)).filter((k) => k >= 0);
  let pure = nums.length === 1 && !toks.some((x) => x[0] === "OTHER");
  if (pure) {
    const k = nums[0];
    const prefix = toks.slice(0, k);
    const suffix = toks.slice(k + 1);
    let seenSign = false;
    for (const x of prefix) {
      if (x[0] === "SIGN") seenSign = true;
      else if (x[0] === "PCT" || (x[0] === "GENERIC" && !seenSign)) pure = false;
    }
    if (suffix.some((x) => x[0] === "GENERIC")) pure = false;
    if (pure) {
      const v = numValue(toks[k][3]);
      if (v === null || !Number.isFinite(v)) return null;
      const neg = prefix.concat(suffix).some((x) => x[0] === "SIGN") || (prefix.some((x) => x[0] === "OPEN") && suffix.some((x) => x[0] === "CLOSE"));
      return neg ? -v : v;
    }
  }
  if (!nums.length) return null; // text around the number: the first number; a dash counts only when adjacent
  const [, i, j, tokn] = toks[nums[0]];
  const v = numValue(tokn);
  if (v === null || !Number.isFinite(v)) return null;
  const before = i >= 1 && cs[i - 1] === "-" && !(i >= 2 && isAlnum(cs[i - 2]));
  const after = j < cs.length && cs[j] === "-" && !(j + 1 < cs.length && isAlnum(cs[j + 1]));
  return before || after ? -v : v;
}

/** Case, spaces, punctuation, diacritics, Arabic letter variants and digits ignored. */
export function normText(s) {
  return asciiDigits(s)
    .normalize("NFKD")
    .replace(/[̀-ًͯ-ٰٟـ]/g, "") // Latin accents, Arabic harakat, tatweel
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .replace(/\s+/g, " ");
}

const LEGAL = new Set([
  "co", "company", "corp", "corporation", "inc", "ltd", "limited", "llc", "plc", "gmbh", "ag", "kg", "sa", "sas", "srl", "spa",
  "bv", "nv", "sro", "as", "oy", "ab", "pte", "pvt", "jsc", "sae", "smc", "the", "and",
  "شركه", "شم", "شمم", "شذمم", "ذمم", "ذات", "مسئوليه", "مسؤوليه", "محدوده",
]);

/** Name without legal-form words (Co., Ltd, GmbH, S.A.E., شركة ...), for a softer second comparison. */
export function coreName(s) {
  const words = [];
  for (const w of normText(s).split(" ")) {
    // "s r o" / "ش م م" → "sro" / "شمم": glue runs of single letters before matching legal forms
    if (w.length === 1 && words.length && words.at(-1).glue) words.at(-1).w += w;
    else words.push({ w, glue: w.length === 1 });
  }
  return words.map((x) => x.w).filter((w) => w && !LEGAL.has(w)).join(" ");
}

export const digitsOnly = (s) => asciiDigits(s).replace(/\D/g, "");

/** Codes like HS: list of digit strings (split on , ; / newlines). */
export function codeList(s) {
  return asciiDigits(s)
    .split(/[,;/\n|]+/)
    .map((c) => c.replace(/\D/g, ""))
    .filter(Boolean);
}

/**
 * Parse a typed number: "1,234.50", "1.234,50", "١٢٣٤٫٥", "12 500 kg", "USD 9,800".
 * Returns null when there is no number.
 */
const COUNTRY_ALIASES = {
  germany: "DE", deutschland: "DE", المانيا: "DE", de: "DE",
  italy: "IT", italia: "IT", ايطاليا: "IT", it: "IT",
  france: "FR", فرنسا: "FR", fr: "FR",
  spain: "ES", espana: "ES", اسبانيا: "ES", es: "ES",
  netherlands: "NL", holland: "NL", "the netherlands": "NL", هولندا: "NL", nl: "NL",
  belgium: "BE", بلجيكا: "BE", be: "BE",
  poland: "PL", بولندا: "PL",
  "czech republic": "CZ", czechia: "CZ", التشيك: "CZ", تشيك: "CZ", cz: "CZ",
  austria: "AT", النمسا: "AT", at: "AT",
  portugal: "PT", البرتغال: "PT", pt: "PT",
  greece: "GR", اليونان: "GR", gr: "GR",
  sweden: "SE", السويد: "SE", se: "SE",
  denmark: "DK", الدنمارك: "DK", dk: "DK",
  finland: "FI", فنلندا: "FI", fi: "FI",
  ireland: "IE", ايرلندا: "IE", ie: "IE",
  hungary: "HU", المجر: "HU", hu: "HU",
  romania: "RO", رومانيا: "RO", ro: "RO",
  bulgaria: "BG", بلغاريا: "BG", bg: "BG",
  slovakia: "SK", سلوفاكيا: "SK", sk: "SK",
  slovenia: "SI", سلوفينيا: "SI", si: "SI",
  croatia: "HR", كرواتيا: "HR", hr: "HR",
  lithuania: "LT", ليتوانيا: "LT", lt: "LT",
  latvia: "LV", لاتفيا: "LV", lv: "LV",
  estonia: "EE", استونيا: "EE", ee: "EE",
  luxembourg: "LU", لوكسمبورغ: "LU", lu: "LU",
  malta: "MT", مالطا: "MT", mt: "MT",
  cyprus: "CY", قبرص: "CY", cy: "CY",
  china: "CN", "p r china": "CN", prc: "CN", الصين: "CN", cn: "CN",
  turkey: "TR", turkiye: "TR", تركيا: "TR", tr: "TR",
  "south korea": "KR", korea: "KR", "republic of korea": "KR", كوريا: "KR", "كوريا الجنوبيه": "KR", kr: "KR",
  india: "IN", الهند: "IN", in: "IN",
  "united states": "US", usa: "US", "u s a": "US", us: "US", امريكا: "US", "الولايات المتحده": "US",
  "united kingdom": "GB", uk: "GB", "u k": "GB", "great britain": "GB", england: "GB", بريطانيا: "GB", gb: "GB",
  japan: "JP", اليابان: "JP", jp: "JP",
  brazil: "BR", البرازيل: "BR", br: "BR",
  "united arab emirates": "AE", uae: "AE", الامارات: "AE", ae: "AE",
  "saudi arabia": "SA", ksa: "SA", السعوديه: "SA",
  egypt: "EG", مصر: "EG", eg: "EG",
};
export const EU = new Set(["AT", "BE", "BG", "HR", "CY", "CZ", "DK", "EE", "FI", "FR", "DE", "GR", "HU", "IE", "IT", "LV", "LT", "LU", "MT", "NL", "PL", "PT", "RO", "SK", "SI", "ES", "SE"]);

/** Country name/code in English or Arabic → ISO-2, or the normalised text if unknown. */
export function countryCode(s) {
  const n = normText(s).replace(/^made in /, "").replace(/^صنع في /, "");
  if (!n) return "";
  return COUNTRY_ALIASES[n] ?? COUNTRY_ALIASES[n.replace(/ /g, "")] ?? n.toUpperCase();
}

// ------------------------------------------------------------------ comparison
/** Comparable key for a field value, or "" when empty. */
export function keyFor(kind, raw) {
  const s = String(raw ?? "").trim();
  if (!s) return "";
  switch (kind) {
    case "acid": case "taxid": return digitsOnly(s);
    case "code": return codeList(s).map((c) => c.slice(0, 6)).sort().join("+");
    case "code3": return normText(s).replace(/ /g, "").toUpperCase().replace("US$", "USD").replace(/^\$$/, "USD").replace(/^€$/, "EUR");
    case "country": return countryCode(s);
    case "number": case "weight": case "money": {
      const n = parseNumber(s);
      return n === null ? normText(s) : String(n);
    }
    default: return normText(s);
  }
}

/** Two typed values agree? Weights within 0.5% (min 0.5 kg), money within 0.01, counts exact. */
export function sameValue(kind, a, b) {
  if (kind === "weight" || kind === "money") {
    const x = parseNumber(a);
    const y = parseNumber(b);
    if (x === null || y === null) return keyFor(kind, a) === keyFor(kind, b);
    const tol = kind === "weight" ? Math.max(0.5, Math.max(Math.abs(x), Math.abs(y)) * 0.005) : 0.01;
    return Math.abs(x - y) <= tol + 1e-9;
  }
  return keyFor(kind, a) === keyFor(kind, b);
}

function groupValues(kind, entries) {
  const groups = []; // { rep, docs: [] }
  for (const [doc, raw] of entries) {
    const g = groups.find((x) => sameValue(kind, x.rep, raw));
    if (g) g.docs.push(doc);
    else groups.push({ rep: raw, docs: [doc] });
  }
  return groups.sort((a, b) => b.docs.length - a.docs.length);
}

const MSG = {
  mismatch: {
    ar: (f, odd, base) => `${f}: المكتوب في ${odd} لا يطابق ${base}. لازم يكون هو نفسه في كل المستندات وبيانات نافذة.`,
    en: (f, odd, base) => `${f}: ${odd} does not match ${base}. It must read the same on every document and in Nafeza.`,
  },
  split: {
    ar: (f) => `${f}: المستندات مختلفة ومفيش أغلبية. اتفق مع المورد على القيمة الصحيحة وعدّل الباقي عليها.`,
    en: (f) => `${f}: the documents disagree with no clear majority. Agree the correct value with your supplier and correct the others.`,
  },
  legalForm: {
    ar: (f, odd) => `${f}: الاسم في ${odd} مختلف فقط في الشكل القانوني (Co. / Ltd / شركة …). يُفضّل توحيده لتجنّب الرفض.`,
    en: (f, odd) => `${f}: ${odd} differs only in the legal form (Co. / Ltd / GmbH …). Make it identical to avoid a rejection.`,
  },
  hsPrefix: {
    ar: (f, odd) => `${f}: البند في ${odd} بنفس أول 6 أرقام لكن التفاصيل مختلفة. راجع البند الكامل مع مستخلصك.`,
    en: (f, odd) => `${f}: ${odd} shares the first 6 digits but the full code differs. Check the full code with your broker.`,
  },
  acidMissing: {
    ar: (d) => `رقم ACID غير مكتوب على ${d}. لازم يظهر رقم ACID على الفاتورة والبوليصة وقائمة التعبئة.`,
    en: (d) => `The ACID number is missing from the ${d}. The ACID must appear on the invoice, bill of lading and packing list.`,
  },
  acidNoRecord: {
    ar: () => "مفيش رقم ACID في بيانات نافذة. اطلب رقم ACID من نافذة (أنت أو مستخلصك بتفويض إلكتروني) وابعته للمورد قبل الشحن.",
    en: () => "No ACID number in the Nafeza record. Request the ACID on Nafeza (you, or your broker by e-authorisation) and send it to your supplier before shipping.",
  },
  acidLength: {
    ar: (v) => `رقم ACID (${v}) ليس 19 رقماً. رقم ACID عادة 19 رقماً — تأكد من نسخه كاملاً من نافذة.`,
    en: (v) => `ACID ${v} is not 19 digits. ACID numbers are usually 19 digits — copy it in full from Nafeza.`,
  },
  taxIdLength: {
    ar: (v) => `الرقم الضريبي (${v}) ليس 9 أرقام. رقم التسجيل الضريبي في مصر عادة 9 أرقام — راجعه مع مستخلصك.`,
    en: (v) => `Tax ID ${v} is not 9 digits. Egyptian tax registration numbers are usually 9 digits — check with your broker.`,
  },
  grossNet: {
    ar: (d) => `في ${d} الوزن الصافي أكبر من الوزن القائم. ده غلط أكيد ولازم يتصحح.`,
    en: (d) => `On the ${d} the net weight is higher than the gross weight. That is always an error.`,
  },
  eurCoo: {
    ar: () => "البضاعة منشأها الاتحاد الأوروبي وعندك شهادة منشأ عادية. شهادة المنشأ العادية ليست EUR.1: للإعفاء الجمركي باتفاقية مصر–الاتحاد الأوروبي اطلب من المورد EUR.1 أو EUR-MED أو إقرار منشأ على الفاتورة.",
    en: () => "EU-origin goods with a plain certificate of origin. A certificate of origin is not an EUR.1: for duty relief under the Egypt–EU Association Agreement ask the supplier for an EUR.1, EUR-MED or an origin declaration on the invoice.",
  },
  eurNone: {
    ar: () => "البضاعة منشأها الاتحاد الأوروبي ومفيش إثبات منشأ تفضيلي. بدون EUR.1 أو EUR-MED أو إقرار منشأ على الفاتورة هتدفع الجمارك كاملة.",
    en: () => "EU-origin goods with no preferential proof of origin. Without an EUR.1, EUR-MED or invoice origin declaration you will likely pay full duty.",
  },
  eurDecl: {
    ar: () => "إقرار المنشأ على الفاتورة يكتبه أي مُصدِّر حتى 6,000 يورو تقريباً؛ فوق كده لازم مُصدِّر معتمد (approved exporter). تأكد مع مستخلصك.",
    en: () => "Any exporter may make an invoice origin declaration up to about EUR 6,000; above that it needs an approved exporter. Check with your broker.",
  },
  eurNotEu: {
    ar: () => "طلبت إعفاء اتفاقية مصر–الاتحاد الأوروبي لكن بلد المنشأ المكتوب ليس دولة في الاتحاد. راجع بلد المنشأ والاتفاقية المناسبة مع مستخلصك.",
    en: () => "You asked for Egypt–EU duty relief but the origin is not an EU country. Check the origin and the right agreement with your broker.",
  },
  airAci: {
    ar: () => "الشحن الجوي: ACI إلزامي على الشحنات الجوية من 1 يناير 2026، فالمورد لازم يرفع المستندات على CargoX قبل الشحن زي البحري.",
    en: () => "Air freight: ACI is mandatory for air shipments since 1 January 2026, so the supplier must upload on CargoX before shipping, as for sea.",
  },
};

const docName = (d, mode, lang) => (d === "bl" && mode === "air" ? DOC_LABELS.awb : DOC_LABELS[d])[lang];
const list = (docs, mode, lang) => docs.map((d) => docName(d, mode, lang)).join(lang === "ar" ? " و" : " and ");

function finding(code, severity, field, docs, fixer, text, values = []) {
  return { code, severity, field, docs, fixer, text, values };
}

/**
 * Cross-check the typed documents.
 * input = { mode: "sea"|"air", docs: { invoice: {exporter: "...", ...}, bl: {...}, ... },
 *           originProof: "none"|"coo"|"eur1"|"eurmed"|"declaration", wantEuRelief: bool }
 * Returns { findings, matrix, counts }.
 */
export function checkShipment(input) {
  const mode = input.mode === "air" ? "air" : "sea";
  const docs = input.docs ?? {};
  const findings = [];
  const matrix = []; // per field: { field, cells: { doc: { raw, status } } }
  const t = (key, ...a) => ({ ar: MSG[key].ar(...a.map((x) => (typeof x === "function" ? x("ar") : x))), en: MSG[key].en(...a.map((x) => (typeof x === "function" ? x("en") : x))) });

  for (const f of FIELDS) {
    const entries = f.docs.map((d) => [d, String(docs[d]?.[f.key] ?? "").trim()]).filter(([, v]) => v);
    const cells = {};
    for (const d of f.docs) cells[d] = { raw: String(docs[d]?.[f.key] ?? "").trim(), status: "empty" };
    for (const [d] of entries) cells[d].status = "ok";
    matrix.push({ field: f, cells });
    if (entries.length < 2) continue;
    const groups = groupValues(f.kind, entries);
    if (groups.length === 1) continue;
    const fname = (l) => f[l];
    const majority = groups[0].docs.length > groups[1].docs.length ? groups[0] : null;
    const odd = majority ? groups.slice(1).flatMap((g) => g.docs) : groups.flatMap((g) => g.docs);
    // soft cases: legal-form-only name difference; HS same first 6 digits
    const soft = majority && odd.every((d) => {
      const v = cells[d].raw;
      if (f.kind === "name") return coreName(v) && coreName(v) === coreName(majority.rep);
      if (f.kind === "code") {
        const a = codeList(v).map((c) => c.slice(0, 6)).sort().join();
        return a === codeList(majority.rep).map((c) => c.slice(0, 6)).sort().join();
      }
      return false;
    });
    for (const d of odd) cells[d].status = soft ? "warn" : "bad";
    if (!majority) {
      findings.push(finding("split", "error", f.key, odd, "supplier", t("split", fname), entries.map(([, v]) => v)));
      continue;
    }
    const base = (l) => list(majority.docs, mode, l);
    // one finding per wrong document, so each goes to whoever issues it
    for (const d of odd) {
      const who = OWNER[d];
      const docL = (l) => docName(d, mode, l);
      const code = soft ? (f.kind === "code" ? "hsPrefix" : "legalForm") : "mismatch";
      const text = soft ? t(code, fname, docL) : t("mismatch", fname, docL, base);
      findings.push(finding(code, soft ? "warn" : "error", f.key, [d], who, text, [cells[d].raw, majority.rep]));
    }
  }

  // ACID: present in Nafeza and on invoice / B/L / packing list
  const acid = digitsOnly(docs.aci?.acid);
  if (!acid) {
    findings.push(finding("acidNoRecord", "error", "acid", ["aci"], "importer", t("acidNoRecord")));
  } else {
    if (acid.length !== 19) findings.push(finding("acidLength", "warn", "acid", ["aci"], "importer", t("acidLength", acid)));
    for (const d of ["invoice", "bl", "pl"]) {
      if (!digitsOnly(docs[d]?.acid)) {
        findings.push(finding("acidMissing", "error", "acid", [d], OWNER[d], t("acidMissing", (l) => docName(d, mode, l))));
        matrix.find((m) => m.field.key === "acid").cells[d].status = "bad";
      }
    }
  }

  const tax = digitsOnly(docs.aci?.taxId || docs.invoice?.taxId);
  if (tax && tax.length !== 9) findings.push(finding("taxIdLength", "warn", "taxId", ["aci"], "importer", t("taxIdLength", tax)));

  for (const d of DOCS) {
    const g = parseNumber(docs[d]?.gross);
    const n = parseNumber(docs[d]?.net);
    if (g !== null && n !== null && n > g + 1e-9) findings.push(finding("grossNet", "error", "net", [d], OWNER[d], t("grossNet", (l) => docName(d, mode, l))));
  }

  // EUR.1 vs certificate of origin (Egypt–EU Association Agreement, PEM rules of origin)
  const origins = ["coo", "invoice", "aci"].map((d) => countryCode(docs[d]?.origin)).filter(Boolean);
  const isEu = origins.some((c) => EU.has(c));
  const proof = input.originProof || "none";
  if (input.wantEuRelief) {
    if (origins.length && !isEu) findings.push(finding("eurNotEu", "warn", "origin", ["coo"], "importer", t("eurNotEu")));
    else if (isEu && proof === "coo") findings.push(finding("eurCoo", "error", "origin", ["coo"], "supplier", t("eurCoo")));
    else if (isEu && proof === "none") findings.push(finding("eurNone", "error", "origin", ["coo"], "supplier", t("eurNone")));
    else if (isEu && proof === "declaration") findings.push(finding("eurDecl", "info", "origin", ["invoice"], "supplier", t("eurDecl")));
  } else if (isEu && proof === "coo") {
    findings.push(finding("eurCoo", "warn", "origin", ["coo"], "supplier", t("eurCoo")));
  }

  if (mode === "air") findings.push(finding("airAci", "info", null, ["aci"], "supplier", t("airAci")));

  const rank = { error: 0, warn: 1, info: 2 };
  findings.sort((a, b) => rank[a.severity] - rank[b.severity]);
  const filled = matrix.reduce((n, m) => n + Object.values(m.cells).filter((c) => c.status !== "empty").length, 0);
  const counts = {
    fields: filled,
    errors: findings.filter((x) => x.severity === "error").length,
    warnings: findings.filter((x) => x.severity === "warn").length,
    info: findings.filter((x) => x.severity === "info").length,
  };
  return { findings, matrix, counts, mode };
}

/** Counts-only summary for the optional WhatsApp message (no names, numbers or values). */
export function summarizeAci(result, lang) {
  const c = result.counts;
  return lang === "en"
    ? `${c.fields} fields checked, ${c.errors} mismatches/errors, ${c.warnings} warnings`
    : `فُحص ${c.fields} حقلاً، ${c.errors} اختلاف/خطأ، ${c.warnings} تنبيه`;
}

/** Plain-text list of what one party must fix (to paste into WhatsApp/email to them). */
export function fixListFor(result, fixer, lang) {
  const items = result.findings.filter((f) => f.fixer === fixer && f.severity !== "info");
  return items.map((f, i) => `${i + 1}. ${f.text[lang]}${f.values.length === 2 && f.values[0] ? ` (${f.values[0]} ≠ ${f.values[1]})` : ""}`).join("\n");
}

/** A fictional sample shipment with typical mistakes (used by the "try a sample" button and the tests). */
export const SAMPLE = {
  mode: "sea",
  originProof: "coo",
  wantEuRelief: true,
  docs: {
    invoice: {
      exporter: "Brno Belting s.r.o.", importer: "Delta Trading Co.", taxId: "123-456-789", acid: "4001234562026110012",
      hs: "4010.12", description: "Conveyor belts, rubber", quantity: "1,200", net: "2,350", value: "9,800.00", currency: "EUR",
      pol: "Hamburg", pod: "Alexandria", origin: "Czech Republic",
    },
    bl: {
      exporter: "BRNO BELTING S.R.O.", importer: "Delta Trading Company", taxId: "123456789", acid: "",
      description: "Conveyor belts rubber", packages: "24", gross: "2,610 kg", pol: "Hamburg", pod: "Alexandria",
    },
    pl: {
      exporter: "Brno Belting sro", importer: "Delta Trading Co", taxId: "123456789", acid: "4001234562026110012",
      description: "Conveyor belts, rubber", quantity: "1200", packages: "26", gross: "2.612,5", net: "2350",
    },
    coo: {
      exporter: "Brno Belting s.r.o.", importer: "Delta Trading Co.", hs: "4010.12", description: "Conveyor belts, rubber",
      gross: "2610", origin: "Czechia",
    },
    aci: {
      exporter: "Brno Belting s.r.o.", importer: "Delta Trading Co.", taxId: "١٢٣٤٥٦٧٨٩", acid: "٤٠٠١٢٣٤٥٦٢٠٢٦١١٠٠١٢",
      hs: "4010.19", description: "Conveyor belts, rubber", quantity: "1200", gross: "2610", net: "2350", value: "9800", currency: "eur",
      pol: "Hamburg", pod: "Alexandria", origin: "CZ",
    },
  },
};
