// Restaurant food cost & menu pricing page: dish editor, live results, CSV download, and a copy
// of the work in this browser's localStorage (never sent anywhere).
import {
  UNITS, channelLabel, computeMenu, defaultState, ingredientCost, menuToCsv, newDish, newIngredient,
  num, plateCost, priceForTarget, restoreState, sampleState, summarizeFoodCost,
} from "./foodcost-core.mjs";
import { track } from "./contact.mjs";
import { lang, setResultSummary } from "./common.mjs";
import { bi, downloadText, h, stackLabels } from "./dom.mjs";

const KEY = "musawwada.foodcost.v1";
const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => [...document.querySelectorAll(sel)];
const statusEl = $("#status");
const setStatus = (ar, en, cls = "") => {
  statusEl.className = `status ${cls}`;
  statusEl.replaceChildren(...bi(ar, en));
};

function load() {
  try {
    return restoreState(localStorage.getItem(KEY)) ?? defaultState();
  } catch {
    return defaultState();
  }
}
let saveOk = true;
function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
    saveOk = true;
  } catch {
    saveOk = false; // private mode / storage blocked: the tool still works, it just won't remember
  }
  $("#saved").replaceChildren(...(saveOk
    ? bi("محفوظ على جهازك في المتصفح ده بس.", "Saved in this browser on your device only.")
    : bi("المتصفح مانع الحفظ، فالبيانات هتضيع لو قفلت الصفحة. نزّل ملف CSV.", "This browser blocks saving, so your data goes when you close the page. Download the CSV.")));
}

let state = load();
let last = null;

const fmt = (n, d = 2) => (n === null || n === undefined || Number.isNaN(n) ? "—" : Number(n).toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d }));
const money = (n) => h("bdi", { class: "ltr" }, fmt(n));
const pct = (n) => h("bdi", { class: "ltr" }, n === null || n === undefined ? "—" : `${fmt(n, 1)}%`);
const cur = () => state.currency;

// ------------------------------------------------------------------ settings (static markup)
function readSettingsIntoForm() {
  $("#currency").value = state.currency;
  $("#target").value = state.target;
  $("#vat").value = state.vat;
  for (const c of state.channels) {
    for (const el of $$(`[data-ch="${c.id}"]`)) {
      if (el.type === "checkbox") el.checked = Boolean(c[el.dataset.k]);
      else el.value = c[el.dataset.k] ?? "";
    }
  }
}

// ------------------------------------------------------------------ dish editor (built here)
const ERR = {
  price: ["اكتب السعر", "Enter the price"],
  qty: ["اكتب الكميات", "Enter the quantities"],
  units: ["الوحدتين مش من نفس النوع", "Units don't match"],
  waste: ["الهالك لازم أقل من 100%", "Waste must be under 100%"],
};

function unitSelect(value, attrs) {
  return h("select", attrs, Object.entries(UNITS).map(([k, u]) => h("option", { value: k, selected: k === value }, `${u.ar} / ${u.en}`)));
}

function field(labelAr, labelEn, input, cls = "") {
  return h("label", { class: `fc-field ${cls}` }, h("span", {}, bi(labelAr, labelEn)), input);
}

function ingRow(dish, ing, i) {
  const a = (k) => ({ "data-dish": dish.id, "data-ing": String(i), "data-k": k });
  const numIn = (k, ph) => h("input", { type: "text", inputmode: "decimal", dir: "ltr", class: "input input-sm w-full", value: ing[k], placeholder: ph, autocomplete: "off", ...a(k) });
  return h("div", { class: "fc-ing", "data-ing-row": String(i) },
    field("المكوّن", "Ingredient", h("input", { type: "text", dir: "auto", class: "input input-sm w-full", value: ing.name, placeholder: lang() === "en" ? "Chicken breast" : "صدور دجاج", maxlength: "80", autocomplete: "off", ...a("name") }), "fc-name"),
    field("كمية الشراء", "Bought qty", numIn("pQty", "1")),
    field("وحدة الشراء", "Bought unit", unitSelect(ing.pUnit, { class: "w-full", ...a("pUnit") })),
    field("سعرها في فاتورة المورد", "Invoice price", numIn("price", "24")),
    field("الهالك %", "Waste %", numIn("waste", "0")),
    field("الكمية في الطبق", "Qty per plate", numIn("uQty", "200")),
    field("وحدة الطبق", "Plate unit", unitSelect(ing.uUnit, { class: "w-full", ...a("uUnit") })),
    h("div", { class: "fc-line" }, h("span", { class: "fc-line-label" }, bi("تكلفته", "Cost")), h("output", { "data-line": `${dish.id}:${i}` })),
    h("button", { type: "button", class: "btn btn-ghost btn-sm fc-x", "data-del-ing": `${dish.id}:${i}`, "aria-label": lang() === "en" ? "Remove ingredient" : "احذف المكوّن", title: lang() === "en" ? "Remove" : "احذف" }, "×"));
}

function dishCard(dish, idx) {
  const on = state.channels.filter((c) => c.on);
  return h("section", { class: "fc-dish", "data-dish-card": dish.id },
    h("div", { class: "fc-dish-head" },
      h("label", { class: "fc-field fc-dish-name" }, h("span", {}, bi(`الطبق ${idx + 1}`, `Dish ${idx + 1}`)),
        h("input", { type: "text", dir: "auto", class: "input w-full", value: dish.name, placeholder: lang() === "en" ? "e.g. Chicken shawarma plate" : "مثلاً: صحن شاورما دجاج", maxlength: "80", autocomplete: "off", "data-dish": dish.id, "data-k": "name" })),
      h("p", { class: "fc-plate" }, bi("تكلفة الطبق", "Plate cost"), h("b", { "data-plate": dish.id }), h("span", { class: "fc-cur" }, cur())),
      state.dishes.length > 1 ? h("button", { type: "button", class: "btn btn-ghost btn-sm", "data-del-dish": dish.id }, bi("احذف الطبق", "Remove dish")) : null),
    h("div", { class: "fc-ings" }, dish.ings.map((g, i) => ingRow(dish, g, i))),
    h("button", { type: "button", class: "btn btn-sm border-base-300 bg-base-100 mt-3", "data-add-ing": dish.id }, bi("+ ضيف مكوّن", "+ Add ingredient")),
    h("div", { class: "fc-prices" },
      field("التغليف للطلب الواحد (علبة، كيس، صوصات…)", "Packaging per order (box, bag, sauces…)",
        h("input", { type: "text", inputmode: "decimal", dir: "ltr", class: "input input-sm w-full", value: dish.packaging, placeholder: "0", autocomplete: "off", "data-dish": dish.id, "data-k": "packaging" }), "fc-pack"),
      on.map((c) => field(`سعره على ${channelLabel(c.id, "ar")}`, `Price on ${channelLabel(c.id, "en")}`,
        h("input", { type: "text", inputmode: "decimal", dir: "ltr", class: "input input-sm w-full", value: dish.prices[c.id] ?? "", placeholder: "0", autocomplete: "off", "data-dish": dish.id, "data-price": c.id })))));
}

function renderDishes() {
  $("#dishes").replaceChildren(...state.dishes.map(dishCard));
  update();
}

// ------------------------------------------------------------------ live numbers + results
function updateLines() {
  for (const d of state.dishes) {
    const { plate } = plateCost(d);
    const el = $(`[data-plate="${d.id}"]`);
    if (el) el.textContent = fmt(plate);
    d.ings.forEach((g, i) => {
      const out = $(`[data-line="${d.id}:${i}"]`);
      if (!out) return;
      const r = ingredientCost(g);
      out.className = r.error && r.error !== "empty" ? "error" : "";
      out.replaceChildren(...(r.error === "empty" ? ["—"] : r.error ? bi(...ERR[r.error]) : [h("bdi", { class: "ltr" }, fmt(r.cost, 3))]));
    });
  }
}

function dishTable(d) {
  const head = h("thead", {}, h("tr", {},
    h("th", {}, bi("القناة", "Channel")),
    h("th", {}, bi("سعر المنيو", "Menu price")),
    h("th", {}, bi("اللي بيوصلك بعد العمولة", "Kept after commission")),
    h("th", {}, bi("التكلفة (أكل + تغليف)", "Cost (food + packaging)")),
    h("th", {}, bi("نسبة تكلفة الأكل", "Food cost %")),
    h("th", {}, bi("هامش الربح للطلب", "Gross margin per order")),
    h("th", {}, bi(`السعر المطلوب لـ ${last.target}%`, `Price for ${last.target}%`))));
  const body = h("tbody", {}, d.channels.map((c) => h("tr", { class: c.priced && c.loses ? "fc-loss" : "" },
    h("td", { class: "fc-ch" }, bi(channelLabel(c.id, "ar"), channelLabel(c.id, "en")),
      c.priced && c.loses ? h("span", { class: "fc-badge" }, bi("بيخسر في كل طلب", "Loses money per order")) : null),
    h("td", { class: "num" }, c.priced ? money(c.price) : h("span", { class: "muted" }, bi("مش مكتوب", "not set"))),
    h("td", { class: "num" }, c.priced ? money(c.kept) : "—"),
    h("td", { class: "num" }, money(c.cost)),
    h("td", { class: `num ${c.priced && c.aboveTarget ? "sev-2" : c.priced ? "st-ok" : ""}` }, c.priced ? (c.foodCostPct === null ? "—" : pct(c.foodCostPct)) : "—"),
    h("td", { class: `num ${c.priced ? (c.loses ? "sev-4" : "st-ok") : ""}` }, c.priced ? [money(c.margin), " ", h("span", { class: "small muted" }, pct(c.marginPct))] : "—"),
    h("td", { class: "num" }, c.targetPrice === null ? bi("مستحيل بالعمولة دي", "Not reachable") : money(c.targetPrice)))));
  return stackLabels(h("table", { class: "fc-table" }, head, body));
}

function lossList() {
  const items = [];
  for (const d of last.dishes) {
    for (const c of d.channels) {
      if (!c.priced || !c.loses) continue;
      const ch = state.channels.find((x) => x.id === c.id);
      const even = priceForTarget(c.cost, { target: 100, vat: last.vat, commission: num(ch.commission) ?? 0, fee: num(ch.fee) ?? 0 });
      items.push(h("li", {},
        h("b", {}, h("bdi", {}, d.name), " · ", bi(channelLabel(c.id, "ar"), channelLabel(c.id, "en"))), " ",
        bi(`بتخسر ${fmt(-c.margin)} ${cur()} في كل طلب.`, `You lose ${fmt(-c.margin)} ${cur()} on every order.`), " ",
        even ? bi(`أقل سعر عشان ما تخسرش: ${fmt(even)} ${cur()}.`, `Break-even price: ${fmt(even)} ${cur()}.`) : null));
    }
  }
  return items;
}

function update() {
  updateLines();
  last = computeMenu(state);
  const has = last.dishes.some((d) => d.plate > 0);
  $("#results").hidden = !has;
  if (!has) {
    setResultSummary("");
    return;
  }
  const { counts } = last;
  $("#tiles").replaceChildren(
    h("div", { class: "tile" }, h("b", {}, counts.dishes), bi("طبق اتحسب", "dishes costed")),
    h("div", { class: "tile" }, h("b", {}, counts.priced), bi("سعر على القنوات", "channel prices")),
    h("div", { class: "tile" }, h("b", { class: counts.losing ? "sev-4" : "st-ok" }, counts.losing), bi("بيخسر", "lose money")),
    h("div", { class: "tile" }, h("b", { class: counts.aboveTarget ? "sev-2" : "st-ok" }, counts.aboveTarget), bi(`فوق ${last.target}% تكلفة`, `above ${last.target}% food cost`)));
  const losses = lossList();
  $("#losses").hidden = !losses.length;
  $("#losses-list").replaceChildren(...losses);
  $("#menu").replaceChildren(...last.dishes.filter((d) => d.plate > 0).map((d) => h("div", { class: "fc-result" },
    h("h3", {}, h("bdi", {}, d.name), " ", h("span", { class: "muted small" }, bi(`تكلفة الطبق ${fmt(d.plate)} ${cur()} · التغليف ${fmt(d.packaging)}`, `Plate cost ${fmt(d.plate)} ${cur()} · packaging ${fmt(d.packaging)}`))),
    h("div", { class: "table-wrap" }, dishTable(d)))));
  setResultSummary(summarizeFoodCost(last, lang()));
}

let tracked = false;
function changed(structural = false) {
  save();
  if (structural) renderDishes();
  else update();
  if (!tracked && last?.counts.priced) {
    tracked = true;
    track("tool_run", { tool: "foodcost", losing: last.counts.losing });
  }
}

// ------------------------------------------------------------------ events
$("#settings").addEventListener("input", (e) => {
  const el = e.target;
  if (el.id === "target" || el.id === "vat") state[el.id] = el.value;
  else if (el.dataset.ch && el.type !== "checkbox") state.channels.find((c) => c.id === el.dataset.ch)[el.dataset.k] = el.value;
  else return;
  changed();
});
$("#settings").addEventListener("change", (e) => {
  const el = e.target;
  if (el.id === "currency") {
    state.currency = el.value;
    changed(true);
  } else if (el.dataset.ch && el.type === "checkbox") {
    state.channels.find((c) => c.id === el.dataset.ch)[el.dataset.k] = el.checked;
    changed(el.dataset.k === "on");
  }
});

const dishOf = (id) => state.dishes.find((d) => d.id === id);
function onDishField(e) {
  const el = e.target;
  const d = el.dataset.dish && dishOf(el.dataset.dish);
  if (!d) return;
  if (el.dataset.price) d.prices[el.dataset.price] = el.value;
  else if (el.dataset.ing !== undefined) d.ings[Number(el.dataset.ing)][el.dataset.k] = el.value;
  else d[el.dataset.k] = el.value;
  changed();
}
$("#dishes").addEventListener("input", onDishField);
$("#dishes").addEventListener("change", (e) => {
  if (e.target.tagName === "SELECT") onDishField(e);
});
$("#dishes").addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  if (b.dataset.addIng) {
    const d = dishOf(b.dataset.addIng);
    d.ings.push(newIngredient());
    changed(true);
    $(`[data-dish-card="${d.id}"] [data-ing-row="${d.ings.length - 1}"] input`)?.focus();
  } else if (b.dataset.delIng) {
    const [id, i] = b.dataset.delIng.split(":");
    const d = dishOf(id);
    d.ings.splice(Number(i), 1);
    if (!d.ings.length) d.ings.push(newIngredient());
    changed(true);
  } else if (b.dataset.delDish) {
    state.dishes = state.dishes.filter((d) => d.id !== b.dataset.delDish);
    changed(true);
  }
});
$("#add-dish").addEventListener("click", () => {
  const d = newDish();
  state.dishes.push(d);
  changed(true);
  $(`[data-dish-card="${d.id}"] input`)?.focus();
});
$("#use-samples").addEventListener("click", () => {
  state = sampleState();
  readSettingsIntoForm();
  changed(true);
  setStatus("ده مثال بأرقام توضيحية، والعمولات فيه مش نسب حقيقية لأي تطبيق. امسحه واكتب أرقامك.", "This is an example with illustrative numbers; its commissions are not any app's real rates. Clear it and type your own.");
  track("tool_run", { tool: "foodcost", sample: true });
  $("#results").scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
});
$("#clear").addEventListener("click", () => {
  state = defaultState();
  readSettingsIntoForm();
  changed(true);
  setStatus("", "");
});
$("#download").addEventListener("click", () => {
  if (!last) return;
  downloadText(`menu_food_cost_${new Date().toISOString().slice(0, 10)}.csv`, `﻿${menuToCsv(last, lang(), state.currency)}`);
});
document.addEventListener("langchange", () => renderDishes());

readSettingsIntoForm();
renderDishes();
save();
