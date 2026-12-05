// Restaurant food cost & menu pricing: pure calculation (no DOM). Used by foodcost-page.mjs and
// tests/unit/foodcost-core.test.mjs.
//
// Definitions (shown to the visitor on the page too):
//   ingredient cost = purchase price / (purchase qty in base unit x (1 - waste%)) x qty used
//   plate cost      = sum of ingredient costs
//   kept per order  = price without VAT - commission% x price - fixed fee per order
//   food cost %     = (plate cost + packaging on this channel) / kept per order
//   gross margin    = kept per order - plate cost - packaging
//   target price    = the menu price at which food cost % = the target food cost %
// No commission rates are built in: every channel starts at 0 and the visitor types the numbers
// from their own contract.
import { parseNumber } from "./aci-core.mjs";

export const UNITS = {
  kg: { dim: "mass", factor: 1000, ar: "كجم", en: "kg" },
  g: { dim: "mass", factor: 1, ar: "جم", en: "g" },
  l: { dim: "vol", factor: 1000, ar: "لتر", en: "L" },
  ml: { dim: "vol", factor: 1, ar: "مل", en: "ml" },
  pc: { dim: "count", factor: 1, ar: "قطعة", en: "piece" },
};

export const CHANNELS = [
  { id: "dinein", ar: "صالة / تيك أواي", en: "Dine-in / takeaway", app: false, packaging: false },
  { id: "own", ar: "توصيل بنفسك", en: "Own delivery", app: false, packaging: true },
  { id: "talabat", ar: "طلبات", en: "Talabat", app: true, packaging: true },
  { id: "hungerstation", ar: "هنقرستيشن", en: "HungerStation", app: true, packaging: true },
  { id: "jahez", ar: "جاهز", en: "Jahez", app: true, packaging: true },
  { id: "keeta", ar: "كيتا", en: "Keeta", app: true, packaging: true },
];

export const CURRENCIES = [
  { id: "SAR", ar: "ريال سعودي", en: "SAR" },
  { id: "EGP", ar: "جنيه مصري", en: "EGP" },
  { id: "AED", ar: "درهم إماراتي", en: "AED" },
  { id: "KWD", ar: "دينار كويتي", en: "KWD" },
  { id: "QAR", ar: "ريال قطري", en: "QAR" },
  { id: "BHD", ar: "دينار بحريني", en: "BHD" },
  { id: "OMR", ar: "ريال عماني", en: "OMR" },
];

/** Empty number box = null; "15%" / "١٥" / "1,250.5" parse; anything else = NaN (invalid). */
export function num(v) {
  if (v === null || v === undefined) return null;
  if (typeof v === "number") return Number.isFinite(v) ? v : NaN;
  const s = String(v).trim();
  if (!s) return null;
  const n = parseNumber(s);
  return n === null ? NaN : n;
}

const round2 = (n) => Math.round(n * 100) / 100;

export function newIngredient() {
  return { name: "", pQty: "1", pUnit: "kg", price: "", waste: "", uQty: "", uUnit: "g" };
}

let seq = 0;
export const newId = (p) => `${p}${Date.now().toString(36)}${(seq++).toString(36)}`;

export function newDish(name = "") {
  return { id: newId("d"), name, packaging: "", prices: {}, ings: [newIngredient()] };
}

export function defaultState() {
  return {
    v: 1,
    currency: "SAR",
    target: "30",
    vat: "",
    channels: CHANNELS.map((c) => ({ id: c.id, on: true, commission: "", fee: "", packaging: c.packaging })),
    dishes: [newDish()],
  };
}

/**
 * One ingredient line -> { cost, error }. error codes: empty | price | qty | units | waste.
 * A line with no name, price and quantity is "empty" and ignored.
 */
export function ingredientCost(ing) {
  const price = num(ing.price);
  const pQty = num(ing.pQty);
  const uQty = num(ing.uQty);
  const waste = num(ing.waste) ?? 0;
  if (price === null && uQty === null && !String(ing.name ?? "").trim()) return { cost: null, error: "empty" };
  if (price === null || Number.isNaN(price) || price < 0) return { cost: null, error: "price" };
  if (pQty === null || Number.isNaN(pQty) || pQty <= 0 || uQty === null || Number.isNaN(uQty) || uQty < 0) return { cost: null, error: "qty" };
  const pu = UNITS[ing.pUnit];
  const uu = UNITS[ing.uUnit];
  if (!pu || !uu || pu.dim !== uu.dim) return { cost: null, error: "units" };
  if (Number.isNaN(waste) || waste < 0 || waste >= 100) return { cost: null, error: "waste" };
  const usable = pQty * pu.factor * (1 - waste / 100);
  return { cost: (price / usable) * uQty * uu.factor, error: null };
}

export function plateCost(dish) {
  const lines = dish.ings.map(ingredientCost);
  const plate = lines.reduce((s, l) => s + (l.cost ?? 0), 0);
  return { plate, lines, errors: lines.filter((l) => l.error && l.error !== "empty").length };
}

/**
 * The menu price at which (plate + packaging) / kept = target.
 * kept(P) = P / (1 + vat) - P x c - fee  ->  P = (cost / target + fee) / (1 / (1 + vat) - c).
 * null when no price can reach the target (commission eats the whole price) or target <= 0.
 */
export function priceForTarget(cost, { target, vat = 0, commission = 0, fee = 0 }) {
  if (!(target > 0)) return null;
  const k = 1 / (1 + vat / 100) - commission / 100;
  if (k <= 0) return null;
  return (cost / (target / 100) + fee) / k;
}

/** One dish on one channel. price is the menu price on that channel (VAT included if vat > 0). */
export function channelResult({ plate, packaging = 0, price, channel, target, vat = 0 }) {
  const commission = num(channel.commission) ?? 0;
  const fee = num(channel.fee) ?? 0;
  const pack = channel.packaging ? packaging : 0;
  const cost = plate + pack;
  const targetPrice = priceForTarget(cost, { target, vat, commission, fee });
  if (price === null || Number.isNaN(price) || price <= 0) {
    return { priced: false, cost, packaging: pack, targetPrice };
  }
  const net = price / (1 + vat / 100);
  const commissionAmt = (price * commission) / 100 + fee;
  const kept = net - commissionAmt;
  const margin = kept - cost;
  return {
    priced: true,
    price,
    net,
    commission: commissionAmt,
    kept,
    cost,
    packaging: pack,
    foodCostPct: kept > 0 ? (cost / kept) * 100 : null,
    margin,
    marginPct: (margin / net) * 100,
    targetPrice,
    loses: margin < 0,
    aboveTarget: kept <= 0 || (cost / kept) * 100 > target + 1e-9,
  };
}

/** Whole menu: every dish x every switched-on channel. */
export function computeMenu(state) {
  const target = num(state.target);
  const vat = num(state.vat) ?? 0;
  const t = target === null || Number.isNaN(target) ? 30 : target;
  const v = Number.isNaN(vat) ? 0 : vat;
  const on = state.channels.filter((c) => c.on);
  const dishes = state.dishes.map((d, i) => {
    const { plate, lines, errors } = plateCost(d);
    const packaging = num(d.packaging);
    const pack = packaging === null || Number.isNaN(packaging) ? 0 : packaging;
    const channels = on.map((c) => ({ id: c.id, ...channelResult({ plate, packaging: pack, price: num(d.prices?.[c.id]), channel: c, target: t, vat: v }) }));
    return { id: d.id, name: String(d.name ?? "").trim() || `#${i + 1}`, plate, packaging: pack, lines, errors, channels };
  });
  const app = new Set(CHANNELS.filter((c) => c.app).map((c) => c.id));
  const priced = dishes.flatMap((d) => d.channels.filter((c) => c.priced).map((c) => ({ dish: d, c })));
  return {
    target: t,
    vat: v,
    dishes,
    counts: {
      dishes: dishes.filter((d) => d.plate > 0).length,
      priced: priced.length,
      losing: priced.filter((x) => x.c.loses).length,
      losingApp: priced.filter((x) => x.c.loses && app.has(x.c.id)).length,
      aboveTarget: priced.filter((x) => x.c.aboveTarget).length,
      errors: dishes.reduce((s, d) => s + d.errors, 0),
    },
  };
}

export const channelLabel = (id, lang) => {
  const c = CHANNELS.find((x) => x.id === id);
  return c ? c[lang === "en" ? "en" : "ar"] : id;
};

const q = (s) => (/[",\r\n]/.test(String(s)) ? `"${String(s).replace(/"/g, '""')}"` : String(s));
const f2 = (n) => (n === null || n === undefined || Number.isNaN(n) ? "" : round2(n).toFixed(2));
const f1 = (n) => (n === null || n === undefined || Number.isNaN(n) ? "" : (Math.round(n * 10) / 10).toFixed(1));

/** One row per dish x channel. Headers in the page language; numbers plain (Excel-friendly). */
export function menuToCsv(result, lang = "ar", currency = "") {
  const en = lang === "en";
  const head = en
    ? ["dish", "channel", "plate_cost", "packaging", "menu_price", "price_without_vat", "commission_and_fees", "kept_per_order", "food_cost_pct", "gross_margin", "gross_margin_pct", `price_for_${result.target}pct_food_cost`, "loses_money", "currency"]
    : ["الطبق", "القناة", "تكلفة الطبق", "التغليف", "سعر المنيو", "السعر بدون ضريبة", "العمولة والرسوم", "اللي بيوصلك", "نسبة تكلفة الأكل %", "هامش الربح", "هامش الربح %", `السعر المطلوب لنسبة ${result.target}%`, "بيخسر؟", "العملة"];
  const out = [head.map(q).join(",")];
  for (const d of result.dishes) {
    for (const c of d.channels) {
      out.push([
        d.name, channelLabel(c.id, lang), f2(d.plate), f2(c.packaging),
        c.priced ? f2(c.price) : "", c.priced ? f2(c.net) : "", c.priced ? f2(c.commission) : "", c.priced ? f2(c.kept) : "",
        c.priced ? f1(c.foodCostPct) : "", c.priced ? f2(c.margin) : "", c.priced ? f1(c.marginPct) : "", f2(c.targetPrice),
        c.priced ? (c.loses ? (en ? "yes" : "نعم") : (en ? "no" : "لا")) : "", currency,
      ].map(q).join(","));
    }
  }
  return out.join("\n") + "\n";
}

/** Counts only - never dish names, prices or costs. */
export function summarizeFoodCost(result, lang) {
  const { dishes, priced, losing, aboveTarget } = result.counts;
  return lang === "en"
    ? `${dishes} dishes, ${priced} dish-channel prices checked, ${losing} lose money, ${aboveTarget} above the target food cost`
    : `${dishes} أطباق، ${priced} سعر على القنوات اتراجع، ${losing} بيخسر، ${aboveTarget} فوق نسبة التكلفة المستهدفة`;
}

/**
 * Example menu for the "try an example" button. Commission numbers here are placeholders for the
 * demo only (the page says so); they are not any app's real rate.
 */
export function sampleState() {
  const s = defaultState();
  s.currency = "SAR";
  s.target = "30";
  s.vat = "15";
  const set = (id, commission, fee) => Object.assign(s.channels.find((c) => c.id === id), { commission, fee });
  set("own", "", "6");
  set("talabat", "25", "");
  set("hungerstation", "22", "1");
  set("jahez", "20", "");
  set("keeta", "18", "");
  s.dishes = [
    {
      id: "d-sample-1", name: "صحن شاورما دجاج", packaging: "1.8",
      prices: { dinein: "26", own: "29", talabat: "29", hungerstation: "29", jahez: "29", keeta: "29" },
      ings: [
        { name: "صدور دجاج", pQty: "1", pUnit: "kg", price: "24", waste: "12", uQty: "200", uUnit: "g" },
        { name: "خبز صاج", pQty: "20", pUnit: "pc", price: "10", waste: "", uQty: "1", uUnit: "pc" },
        { name: "ثومية", pQty: "1", pUnit: "kg", price: "16", waste: "", uQty: "40", uUnit: "g" },
        { name: "بطاطس مجمدة", pQty: "2.5", pUnit: "kg", price: "19", waste: "", uQty: "150", uUnit: "g" },
        { name: "زيت قلي", pQty: "1.5", pUnit: "l", price: "14", waste: "", uQty: "30", uUnit: "ml" },
        { name: "مخلل وخضار", pQty: "1", pUnit: "kg", price: "8", waste: "15", uQty: "50", uUnit: "g" },
      ],
    },
    {
      id: "d-sample-2", name: "برجر لحم دبل", packaging: "2.2",
      prices: { dinein: "30", own: "32", talabat: "30", hungerstation: "30", jahez: "30", keeta: "30" },
      ings: [
        { name: "لحم بقري مفروم", pQty: "1", pUnit: "kg", price: "42", waste: "8", uQty: "300", uUnit: "g" },
        { name: "خبز برجر", pQty: "12", pUnit: "pc", price: "15", waste: "", uQty: "1", uUnit: "pc" },
        { name: "شريحة جبن", pQty: "84", pUnit: "pc", price: "48", waste: "", uQty: "2", uUnit: "pc" },
        { name: "خس وطماطم وبصل", pQty: "1", pUnit: "kg", price: "9", waste: "20", uQty: "60", uUnit: "g" },
        { name: "صوص", pQty: "1", pUnit: "kg", price: "18", waste: "", uQty: "30", uUnit: "g" },
        { name: "بطاطس مجمدة", pQty: "2.5", pUnit: "kg", price: "19", waste: "", uQty: "150", uUnit: "g" },
      ],
    },
  ];
  return s;
}

/** Restore a saved state; anything malformed falls back to defaults (never throws). */
export function restoreState(raw) {
  try {
    const s = typeof raw === "string" ? JSON.parse(raw) : raw;
    if (!s || s.v !== 1 || !Array.isArray(s.dishes) || !Array.isArray(s.channels)) return null;
    const base = defaultState();
    base.currency = CURRENCIES.some((c) => c.id === s.currency) ? s.currency : base.currency;
    base.target = String(s.target ?? base.target);
    base.vat = String(s.vat ?? "");
    base.channels = base.channels.map((c) => {
      const saved = s.channels.find((x) => x && x.id === c.id) ?? {};
      return { id: c.id, on: saved.on ?? c.on, commission: String(saved.commission ?? ""), fee: String(saved.fee ?? ""), packaging: saved.packaging ?? c.packaging };
    });
    const str = (v, d = "") => (v === undefined || v === null ? d : String(v));
    base.dishes = s.dishes.filter(Boolean).slice(0, 100).map((d) => ({
      id: str(d.id) || newId("d"),
      name: str(d.name),
      packaging: str(d.packaging),
      prices: Object.fromEntries(Object.entries(d.prices ?? {}).map(([k, v]) => [k, str(v)])),
      ings: (Array.isArray(d.ings) && d.ings.length ? d.ings : [newIngredient()]).slice(0, 80).map((g) => ({
        name: str(g.name), pQty: str(g.pQty, "1"), pUnit: UNITS[g.pUnit] ? g.pUnit : "kg", price: str(g.price),
        waste: str(g.waste), uQty: str(g.uQty), uUnit: UNITS[g.uUnit] ? g.uUnit : "g",
      })),
    }));
    if (!base.dishes.length) base.dishes = [newDish()];
    return base;
  } catch {
    return null;
  }
}
