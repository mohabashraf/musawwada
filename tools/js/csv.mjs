// CSV parsing, header mapping and value normalisation for the Mudad/WPS checker.
//
// Real Mudad / Qiwa / GOSI exports differ in column names (Arabic or English) and value
// spellings. This module maps them onto the exact columns the tested Python package
// (src/wps_check) expects. Columns that are not mapped - names, national IDs, IBANs - are
// dropped here, in the browser, and never reach the rule engine. Pure functions, no DOM.

const MONEY = "money";

/** Field kinds: money | text | nationality | contract_status | gosi_status | bool | id */
export const SCHEMAS = {
  mudad: {
    key: "mudad",
    fields: [
      { name: "row_id", kind: "id" },
      { name: "basic_salary", kind: MONEY },
      { name: "housing_allowance", kind: MONEY },
      { name: "other_allowances", kind: MONEY },
      { name: "deductions", kind: MONEY },
      { name: "net_salary", kind: MONEY },
    ],
  },
  qiwa: {
    key: "qiwa",
    fields: [
      { name: "row_id", kind: "id" },
      { name: "nationality", kind: "nationality" },
      { name: "contract_status", kind: "contract_status" },
      { name: "contract_documented", kind: "bool" },
      { name: "contract_basic_salary", kind: MONEY },
      { name: "job_title", kind: "text" },
    ],
  },
  gosi: {
    key: "gosi",
    fields: [
      { name: "row_id", kind: "id" },
      { name: "status", kind: "gosi_status" },
      { name: "basic_wage", kind: MONEY },
      { name: "housing_allowance", kind: MONEY },
      { name: "occupation", kind: "text" },
    ],
  },
};

// Header synonyms (compared after normalising case, spaces, "_" and "-"). Order = preference.
const SYNONYMS = {
  row_id: ["row id", "id", "employee id", "employee no", "employee number", "emp id", "emp no",
    "staff id", "ref", "رقم الموظف", "الرقم الوظيفي", "المعرف", "معرف الموظف", "رقم السجل"],
  basic_salary: ["basic", "basic salary", "basic pay", "الراتب الأساسي", "الأساسي", "الاجر الأساسي", "الأجر الأساسي"],
  housing_allowance: ["housing", "housing allowance", "بدل السكن", "السكن", "بدل سكن"],
  other_allowances: ["other allowances", "other allowance", "allowances", "بدلات أخرى", "البدلات الأخرى", "بدلات اخرى", "البدلات"],
  deductions: ["deductions", "total deductions", "deduction", "الاستقطاعات", "الخصومات", "إجمالي الاستقطاعات", "استقطاعات"],
  net_salary: ["net salary", "net pay", "net", "net amount", "صافي الراتب", "الصافي", "صافي الأجر", "المبلغ المحول"],
  nationality: ["nationality", "الجنسية"],
  contract_status: ["contract status", "status", "حالة العقد", "الحالة"],
  contract_documented: ["contract documented", "documented", "authenticated", "توثيق العقد", "العقد موثق", "موثق", "حالة التوثيق"],
  contract_basic_salary: ["contract basic salary", "contract salary", "basic salary", "salary", "الراتب الأساسي في العقد", "راتب العقد", "الراتب الأساسي", "الراتب"],
  job_title: ["job title", "title", "occupation", "profession", "المسمى الوظيفي", "المهنة", "الوظيفة"],
  status: ["status", "gosi status", "registration status", "الحالة", "حالة الاشتراك", "حالة التسجيل"],
  basic_wage: ["basic wage", "basic salary", "basic", "wage", "الأجر الأساسي", "الراتب الأساسي", "الأساسي", "الأجر"],
  occupation: ["occupation", "profession", "job title", "المهنة", "المسمى الوظيفي"],
};

const normHeader = (h) => String(h ?? "").trim().toLowerCase().replace(/[\s_\-]+/g, " ").replace(/[إأآ]/g, "ا");

// ---------------------------------------------------------------------------------------------
// CSV parsing (RFC 4180 + BOM + ";" delimiter detection)
// ---------------------------------------------------------------------------------------------
export function parseCsv(text) {
  let s = String(text);
  if (s.charCodeAt(0) === 0xfeff) s = s.slice(1);
  const firstLine = s.slice(0, s.search(/\r?\n|$/));
  const delim = (firstLine.match(/;/g) || []).length > (firstLine.match(/,/g) || []).length ? ";" : ",";
  const rows = [];
  let row = [];
  let field = "";
  let inQuotes = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (inQuotes) {
      if (ch === '"') {
        if (s[i + 1] === '"') {
          field += '"';
          i++;
        } else inQuotes = false;
      } else field += ch;
    } else if (ch === '"') inQuotes = true;
    else if (ch === delim) {
      row.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && s[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += ch;
  }
  if (field !== "" || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ""));
}

// ---------------------------------------------------------------------------------------------
// Header mapping
// ---------------------------------------------------------------------------------------------
/** { fieldName: columnIndex | null }. Exact schema names win, then synonyms; one column per field. */
export function autoMap(header, schema) {
  const norm = header.map(normHeader);
  const used = new Set();
  const mapping = Object.fromEntries(schema.fields.map((f) => [f.name, null]));
  const claim = (field, idx) => {
    if (idx >= 0 && !used.has(idx) && mapping[field] === null) {
      mapping[field] = idx;
      used.add(idx);
    }
  };
  for (const f of schema.fields) claim(f.name, norm.indexOf(normHeader(f.name)));
  for (const f of schema.fields) {
    for (const syn of SYNONYMS[f.name] ?? []) {
      if (mapping[f.name] !== null) break;
      claim(f.name, norm.findIndex((h, i) => h === normHeader(syn) && !used.has(i)));
    }
  }
  return mapping;
}

export function missingFields(mapping, schema) {
  return schema.fields.map((f) => f.name).filter((n) => mapping[n] === null || mapping[n] === undefined);
}

// ---------------------------------------------------------------------------------------------
// Value normalisation (unknown spellings pass through so the Python validator reports them)
// ---------------------------------------------------------------------------------------------
const AR_DIGITS = "٠١٢٣٤٥٦٧٨٩";
const FA_DIGITS = "۰۱۲۳۴۵۶۷۸۹";
const toAsciiDigits = (s) =>
  s.replace(/[٠-٩]/g, (d) => String(AR_DIGITS.indexOf(d))).replace(/[۰-۹]/g, (d) => String(FA_DIGITS.indexOf(d)));

const lookup = (table, v) => {
  const k = normHeader(v);
  for (const [canon, words] of Object.entries(table)) if (words.some((w) => normHeader(w) === k)) return canon;
  return v;
};

const NATIONALITY = {
  SA: ["sa", "ksa", "saudi", "saudi arabia", "سعودي", "سعودية", "السعودية"],
  NON_SA: ["non_sa", "non sa", "non saudi", "non-saudi", "expat", "غير سعودي", "غير سعودية", "وافد", "وافدة"],
};
const CONTRACT_STATUS = {
  active: ["active", "valid", "نشط", "ساري", "سارية", "فعال"],
  terminated: ["terminated", "ended", "expired", "inactive", "منتهي", "منتهية", "منتهٍ", "ملغي", "مفسوخ"],
};
const GOSI_STATUS = {
  active: ["active", "registered", "نشط", "مسجل", "على رأس العمل"],
  inactive: ["inactive", "terminated", "excluded", "غير نشط", "مستبعد", "منتهي", "ترك العمل"],
};
const BOOL = {
  true: ["true", "yes", "y", "1", "نعم", "موثق", "موثّق", "documented", "authenticated"],
  false: ["false", "no", "n", "0", "لا", "غير موثق", "غير موثّق", "not documented"],
};

export function normalizeValue(kind, raw) {
  const v = String(raw ?? "").trim().replace(/\s+/g, " ");
  if (v === "") return "";
  switch (kind) {
    case MONEY:
      return toAsciiDigits(v)
        .replace(/٫/g, ".")
        .replace(/[,٬\s]/g, "")
        .replace(/^(SAR|SR|ر\.?س\.?|ريال)/i, "")
        .replace(/(SAR|SR|ر\.?س\.?|ريال)$/i, "");
    case "nationality":
      return lookup(NATIONALITY, v);
    case "contract_status":
      return lookup(CONTRACT_STATUS, v);
    case "gosi_status":
      return lookup(GOSI_STATUS, v);
    case "bool":
      return lookup(BOOL, v);
    case "id":
      return toAsciiDigits(v);
    default:
      return v;
  }
}

// ---------------------------------------------------------------------------------------------
// Canonical CSV for the rule engine
// ---------------------------------------------------------------------------------------------
const q = (s) => (/[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);

/** rows[0] is the header. Output: schema columns only, in schema order, "\n" line endings. */
export function buildCanonicalCsv(rows, mapping, schema) {
  const out = [schema.fields.map((f) => f.name).join(",")];
  for (const row of rows.slice(1)) {
    const vals = schema.fields.map((f) => normalizeValue(f.kind, mapping[f.name] == null ? "" : row[mapping[f.name]]));
    if (vals.every((v) => v === "")) continue;
    out.push(vals.map(q).join(","));
  }
  return out.join("\n") + "\n";
}
