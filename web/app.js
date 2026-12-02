// The viewer: runs the same engine as the build, in the browser, on the saved
// snapshot of public data. The questionnaire and the representative's
// corrections rebuild the twin live.

import city from "../cities/beer-sheva.js";
import { QUESTIONS, defaultAnswers } from "../model/questionnaire.js";
import { LINK_KINDS, RESPONDERS, SECTORS, TYPE, TYPES } from "../model/types.js";
import { renderReport } from "../src/report.js";
import { simulateFailure } from "../src/simulate.js";
import { buildTwin } from "../src/twin.js";

const TIER_HE = { critical: "קריטי", high: "גבוה", medium: "בינוני", low: "נמוך" };
// Map colors come from the page's theme tokens, so both themes stay readable.
const tok = (name) => getComputedStyle(document.documentElement).getPropertyValue(`--${name}`).trim();
const TIER_COLOR = new Proxy({}, { get: (_, tier) => tok(String(tier)) });
const STATUS_HE = { failed: "מושבת", degraded: "מושפע" };
const store = {
  get(key, fallback) {
    try {
      return JSON.parse(localStorage.getItem(key)) ?? fallback;
    } catch {
      return fallback;
    }
  },
  set(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      /* storage may be unavailable; the session still works */
    }
  },
};

const state = {
  snapshot: null,
  answers: { ...defaultAnswers(), ...store.get(`answers:${city.id}`, {}) },
  overrides: store.get(`overrides:${city.id}`, { added: [], removed: [], edited: [], links: [] }),
  twin: null,
  selected: null,
  simulation: null,
  hiddenSectors: new Set(),
  // Start small: one area and the core types. "כל העיר" shows everything.
  focus: city.focus ? { ...city.focus } : null,
  // "setup": the four onboarding steps. "system": the finished twin.
  mode: store.get(`mode:${city.id}`, "setup"),
  pendingPoint: null,
};

const $ = (id) => document.getElementById(id);
const esc = (text) => String(text ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const fmt = (n) => Number(n).toLocaleString("he-IL");

// ---------- map ----------
const map = L.map("map", { preferCanvas: true, zoomControl: true }).setView(city.center, 13);
L.tileLayer("https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png", {
  maxZoom: 19,
  attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> &copy; <a href="https://carto.com/">CARTO</a>',
}).addTo(map);
// A light vector basemap of the main roads (OpenStreetMap), drawn from a local
// file so the map stays readable where tile servers are unreachable.
const roadLayer = L.layerGroup().addTo(map);
const pointLayer = L.layerGroup().addTo(map);

async function drawRoads() {
  try {
    const response = await fetch(new URL(`../data/${city.id}/basemap.json`, import.meta.url));
    if (!response.ok) return;
    const basemap = await response.json();
    const css = getComputedStyle(document.documentElement);
    const color = css.getPropertyValue("--road").trim() || "#9aa3b2";
    const WEIGHT = { trunk: 3, primary: 2.5, secondary: 1.8, tertiary: 1 };
    for (const road of basemap.roads) {
      L.polyline(road.c, { color, weight: WEIGHT[road.k] ?? 1, opacity: 0.7, interactive: false }).addTo(roadLayer);
    }
    map.attributionControl.addAttribution(basemap.attribution);
  } catch {
    /* the basemap is decoration; the twin works without it */
  }
}
const linkLayer = L.layerGroup().addTo(map);

// In "add" mode a click anywhere, on a marker too, places the new entity.
function placePending(latlng) {
  if (!state.pendingPoint) return false;
  state.pendingPoint = latlng;
  openAddDialog(latlng);
  return true;
}
map.on("click", (event) => placePending(event.latlng));

function radiusOf(entity) {
  return 3 + (entity.criticality / 100) * 7;
}

function drawPoints() {
  pointLayer.clearLayers();
  const sim = state.simulation;
  const simStatus = sim ? new Map(sim.affected.map((row) => [row.id, row.status])) : null;

  for (const entity of state.twin.entities) {
    if (state.hiddenSectors.has(TYPE[entity.type].sector)) continue;
    let color = TIER_COLOR[entity.tier];
    let opacity = 0.85;
    if (sim) {
      const status = entity.id === sim.source.id ? "failed" : simStatus.get(entity.id);
      color = status === "failed" ? tok("critical") : status === "degraded" ? tok("high") : tok("low");
      opacity = status ? 0.95 : 0.35;
    }
    const marker = L.circleMarker([entity.lat, entity.lng], {
      radius: radiusOf(entity),
      color: entity.id === state.selected ? tok("text") : color,
      weight: entity.id === state.selected ? 3 : 1,
      fillColor: color,
      fillOpacity: opacity,
    });
    const anchor = state.focus && ["hospital", "academic", "fire-station"].includes(entity.type);
    marker.bindTooltip(
      anchor ? esc(entity.name) : `${esc(entity.name)}<br>${esc(TYPE[entity.type].he)} · ${entity.criticality}`,
      anchor ? { permanent: true, direction: "top", className: "anchor-label", offset: [0, -6] } : {}
    );
    marker.on("click", (event) => {
      L.DomEvent.stopPropagation(event);
      if (placePending(event.latlng)) return;
      select(entity.id);
    });
    marker.addTo(pointLayer);
  }
}

const LINK_COLOR = { supply: "critical", network: "accent", access: "high", operational: "muted", protection: "low" };

// In the focused view every link is drawn, thin; the selected entity's links
// stand out. In the whole city only the selected entity's links are drawn.
function drawLinks() {
  linkLayer.clearLayers();
  const byId = state.byId;
  const all = !!state.focus;
  if (!all && !state.selected) return;
  for (const link of state.twin.links) {
    const mine = link.from === state.selected || link.to === state.selected;
    if (!all && !mine) continue;
    const from = byId.get(link.from);
    const to = byId.get(link.to);
    if (!from || !to) continue;
    if (state.hiddenSectors.has(TYPE[from.type].sector) || state.hiddenSectors.has(TYPE[to.type].sector)) continue;
    const faded = state.selected && !mine;
    L.polyline(
      [
        [from.lat, from.lng],
        [to.lat, to.lng],
      ],
      {
        color: tok(LINK_COLOR[link.kind] ?? "muted"),
        weight: mine ? 3 : link.kind === "supply" ? 2 : 1.4,
        dashArray: link.kind === "protection" || link.kind === "operational" ? "4 5" : null,
        opacity: faded ? 0.15 : mine ? 0.95 : 0.6,
        interactive: false,
      }
    ).addTo(linkLayer);
  }
}

function drawLegend() {
  const counts = {};
  for (const entity of state.twin.entities) {
    const sector = TYPE[entity.type].sector;
    counts[sector] = (counts[sector] ?? 0) + 1;
  }
  const tiers = Object.entries(TIER_HE)
    .map(([id, he]) => `<div><span class="dot" style="background:${TIER_COLOR[id]}"></span> ${he}</div>`)
    .join("");
  const sectors = Object.entries(counts)
    .map(
      ([id, count]) =>
        `<label><input type="checkbox" data-sector="${id}" ${state.hiddenSectors.has(id) ? "" : "checked"}/> ${esc(SECTORS[id])} (${fmt(count)})</label>`
    )
    .join("");
  const kinds = state.focus
    ? `<hr><b>קשרים</b>${Object.entries(LINK_COLOR)
        .map(([kind, color]) => `<div><span class="line ${kind}" style="border-color:${tok(color)}"></span> ${LINK_KINDS[kind].he}</div>`)
        .join("")}`
    : "";
  $("legend").innerHTML = `<b>קריטיות</b>${tiers}${kinds}<hr><b>שכבות</b>${sectors}`;
  $("legend").querySelectorAll("input[data-sector]").forEach((input) =>
    input.addEventListener("change", () => {
      if (input.checked) state.hiddenSectors.delete(input.dataset.sector);
      else state.hiddenSectors.add(input.dataset.sector);
      drawPoints();
    })
  );
}

// ---------- panels ----------
// Step buttons ("הבא") and the finish button, wherever they are rendered.
document.addEventListener("click", (event) => {
  const next = event.target.closest("[data-next]");
  if (next) showTab(next.dataset.next);
  if (event.target.closest("[data-finish]")) setMode("system");
});

function setMode(mode) {
  state.mode = mode;
  store.set(`mode:${city.id}`, mode);
  document.body.classList.toggle("mode-system", mode === "system");
  state.simulation = null;
  $("sim-banner").hidden = true;
  if (mode === "system") {
    renderSystem();
    showTab("system");
  } else {
    showTab("questionnaire");
  }
  renderHeadline();
  drawPoints();
  drawLinks();
}

function showTab(id) {
  document.querySelectorAll(".tabs button").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.tab === id)));
  document.querySelectorAll(".tab").forEach((t) => (t.hidden = t.id !== `tab-${id}`));
}
document.querySelectorAll(".tabs button").forEach((b) => b.addEventListener("click", () => showTab(b.dataset.tab)));

function renderQuestionnaire() {
  const form = $("questionnaire");
  form.innerHTML = QUESTIONS.map((q, index) => {
    const type = q.multiple ? "checkbox" : "radio";
    const value = state.answers[q.id];
    const options = q.options
      .map((o) => {
        const checked = q.multiple ? value.includes(o.id) : value === o.id;
        return `<label><input type="${type}" name="${q.id}" value="${o.id}" ${checked ? "checked" : ""}/> ${esc(o.text)}</label>`;
      })
      .join("");
    return `<fieldset><legend>${index + 1}. ${esc(q.text)}</legend>${options}</fieldset>`;
  }).join("");
  form.addEventListener("change", () => {
    for (const q of QUESTIONS) {
      const checked = [...form.querySelectorAll(`input[name="${q.id}"]:checked`)].map((i) => i.value);
      state.answers[q.id] = q.multiple ? checked : checked[0] ?? q.default;
    }
    store.set(`answers:${city.id}`, state.answers);
    rebuild();
  });
}

function renderHeadline() {
  const { coverage, links, gaps, entities } = state.twin;
  if (state.mode === "system") {
    const critical = entities.filter((e) => e.tier === "critical" || e.tier === "high").length;
    $("headline").innerHTML = `<div class="stat"><b>${fmt(entities.length)}</b><span>נכסים במעקב</span></div>
      <div class="stat"><b>${fmt(critical)}</b><span>קריטיים וגבוהים</span></div>
      <div class="stat"><b>${fmt(links.length)}</b><span>קשרי תלות</span></div>
      <div class="stat"><b>${fmt(gaps.filter((g) => g.kind === "missing-layer").length)}</b><span>שכבות חסרות</span></div>`;
    return;
  }
  const critical = entities.filter((e) => e.tier === "critical").length;
  const stat = (value, label) => `<div class="stat"><b>${value}</b><span>${label}</span></div>`;
  $("headline").innerHTML = [
    stat(fmt(coverage.entities), "ישויות"),
    stat(`${coverage.typesFound}/${coverage.typesExpected}`, "סוגי ישויות כוסו"),
    stat(`${Math.floor(coverage.automaticShare * 1000) / 10}%`, "נאסף אוטומטית"),
    stat(fmt(links.length), "קשרים שהוסקו"),
    stat(fmt(critical), "קריטיות"),
    stat(fmt(gaps.length), "פערים"),
  ].join("");
}

function renderOverview() {
  const { coverage, sources, links } = state.twin;
  const byKind = {};
  for (const link of links) byKind[link.kind] = (byKind[link.kind] ?? 0) + 1;
  const sourceRows = sources
    .map(
      (s) =>
        `<tr><td>${esc(s.source)}</td><td>${s.ok ? fmt(s.entities) : "נכשל"}</td><td>${s.ok ? fmt(s.fetched) : ""}</td><td class="muted">${esc(s.publisher ?? s.dataset ?? "")}</td></tr>`
    )
    .join("");
  const kindRows = Object.entries(byKind)
    .map(([kind, count]) => `<tr><td>${LINK_KINDS[kind].he}</td><td>${fmt(count)}</td><td class="muted">${LINK_KINDS[kind].effect}</td></tr>`)
    .join("");
  const top = [...state.twin.entities].sort((a, b) => b.criticality - a.criticality).slice(0, 12);
  const topRows = top
    .map((e) => `<li><button class="link" data-select="${esc(e.id)}">${esc(e.name)}</button> <span class="tier ${e.tier}">${e.criticality}</span> <span class="muted">${esc(TYPE[e.type].he)}</span></li>`)
    .join("");

  $("tab-overview").innerHTML = `
    <h3>כיסוי</h3>
    <p>${coverage.typesFound} מתוך ${coverage.typesExpected} סוגי ישויות צפויים נמצאו במידע ציבורי.</p>
    <div class="bar"><i style="width:${coverage.typeCoverage * 100}%"></i></div>
    <p class="muted">חסרים: ${coverage.typesMissing.map((id) => esc(TYPE[id].he)).join(", ") || "אין"}</p>
    <h3>הקריטיות ביותר</h3>
    <ul class="list">${topRows}</ul>
    <h3>קשרים שהוסקו</h3>
    <table><tr><th>סוג</th><th>כמות</th><th>כשהספק נופל</th></tr>${kindRows}</table>
    <h3>מקורות שנשאבו</h3>
    <table><tr><th>מקור</th><th>ישויות</th><th>רשומות</th><th>מפרסם</th></tr>${sourceRows}</table>
    <p class="muted">נשאב ב-${esc(state.twin.dataFetchedAt.slice(0, 10))}. להרצה מחדש: <code>npm run fetch</code></p>
    <div class="step-nav"><button data-next="questionnaire" type="button">הקודם</button><button class="primary" data-next="entity" type="button">הבא: ישויות</button></div>`;
  bindSelectLinks($("tab-overview"));
}

function bindSelectLinks(root) {
  root.querySelectorAll("[data-select]").forEach((b) => b.addEventListener("click", () => select(b.dataset.select)));
}

function renderEntity() {
  const pane = $("tab-entity");
  const entity = state.byId.get(state.selected);
  if (!entity) {
    pane.innerHTML = `<p class="muted">לחצו על ישות במפה כדי לראות למה קיבלה את הציון, במה היא תלויה ומה היא מזינה. אפשר גם להסיר ישות שגויה.</p>
      <div class="step-nav"><button data-next="overview" type="button">הקודם</button><button class="primary" data-next="gaps" type="button">הבא: פערים</button></div>`;
    return;
  }
  const byId = state.byId;
  const rowsOf = (links, side) =>
    links
      .map((l) => {
        const other = byId.get(l[side]);
        return other
          ? `<li><button class="link" data-select="${esc(other.id)}">${esc(other.name)}</button> <span class="muted">· ${LINK_KINDS[l.kind].he} · ${esc(l.rule)}${l.meters ? ` · ${fmt(l.meters)} מ'` : ""}</span></li>`
          : "";
      })
      .join("");
  const dependsOn = state.twin.links.filter((l) => l.to === entity.id);
  const feeds = state.twin.links.filter((l) => l.from === entity.id);
  const unresolved = state.twin.unresolved.filter((u) => u.to === entity.type);
  const factors = entity.factors.map((f) => `<tr><td>${esc(f.label)}</td><td>${f.delta > 0 ? "+" : ""}${f.delta}</td></tr>`).join("");
  const src = entity.source;

  pane.innerHTML = `
    <h3>${esc(entity.name)}</h3>
    <p>${esc(TYPE[entity.type].he)} <span class="tier ${entity.tier}">${entity.criticality} · ${TIER_HE[entity.tier]}</span></p>
    ${entity.detail ? `<p class="muted">${esc(entity.detail)}</p>` : ""}
    <p class="muted">מקור: ${src?.url ? `<a href="${esc(src.url)}" target="_blank" rel="noreferrer">${esc(src.publisher ?? src.dataset)}</a>` : esc(src?.publisher ?? "")} · ${esc(entity.confidence)}</p>
    <div class="row" style="justify-content:flex-start">
      <button class="primary" id="simulate">מה אם תיפול?</button>
      <button id="remove-entity">הסרה מהתאום</button>
    </div>
    <h3>למה הציון הזה</h3>
    <table>${factors}</table>
    <h3>תלויה ב- (${dependsOn.length})</h3>
    <ul class="list">${rowsOf(dependsOn.slice(0, 30), "from") || '<li class="muted">אין ספקים במפה</li>'}</ul>
    ${unresolved.length ? `<p class="muted">תלות שלא נפתרה: ${unresolved.map((u) => esc(TYPE[u.from].he)).join(", ")} (חסר במידע)</p>` : ""}
    <h3>מזינה את (${feeds.length})</h3>
    <ul class="list">${rowsOf(feeds.slice(0, 30), "to") || '<li class="muted">אין</li>'}</ul>
    ${feeds.length > 30 ? `<p class="muted">ועוד ${feeds.length - 30}</p>` : ""}
    <div class="step-nav"><button data-next="overview" type="button">הקודם</button><button class="primary" data-next="gaps" type="button">הבא: פערים</button></div>`;
  bindSelectLinks(pane);
  $("simulate").addEventListener("click", () => runSimulation(entity.id));
  $("remove-entity").addEventListener("click", () => {
    state.overrides.removed.push(entity.id);
    saveOverrides();
    state.selected = null;
    rebuild();
  });
}

function renderGaps() {
  const { gaps } = state.twin;
  const items = gaps
    .map(
      (g) => `<li>
        <b>${esc(g.title)}</b> <span class="muted">(${g.priority})</span><br>
        ${esc(g.detail)}<br>
        <span class="gap-ask">אצל מי המידע: ${esc(g.ask)}</span>
        ${g.kind === "missing-layer" ? `<br><button data-add="${esc(g.type)}">הוספה ידנית במפה</button>` : ""}
        ${g.kind === "verify" ? `<br><button data-verify="${esc(g.entity)}">אומת</button>` : ""}
      </li>`
    )
    .join("");
  const o = state.overrides;
  const corrections = o.added.length + o.removed.length + o.edited.length;
  $("tab-gaps").innerHTML = `
    <p class="muted">הרשימה ממוינת לפי עדיפות. זה סדר העבודה בפגישה עם נציג הרשות.</p>
    <div class="row" style="justify-content:flex-start">
      <button id="export-overrides">ייצוא תיקונים (${corrections})</button>
      <label class="link" style="cursor:pointer">ייבוא תיקונים<input type="file" id="import-overrides" accept="application/json" hidden></label>
      ${corrections ? '<button id="reset-overrides">איפוס תיקונים</button>' : ""}
    </div>
    <ul class="list">${items}</ul>
    <div class="finish">
      <p>אפשר לסיים גם כשנשארו פערים. המערכת תסמן את מה שעדיין הערכה, ותמיד אפשר לחזור לכאן ולהשלים.</p>
      <div class="step-nav"><button data-next="entity" type="button">הקודם</button><button class="primary" data-finish type="button">סיום: הפקת המערכת</button></div>
    </div>`;

  $("tab-gaps").querySelectorAll("[data-add]").forEach((b) =>
    b.addEventListener("click", () => {
      state.pendingPoint = { type: b.dataset.add };
      $("add-type").value = b.dataset.add;
      map.getContainer().style.cursor = "crosshair";
      banner(`לחצו במפה על מיקום ה${TYPE[b.dataset.add].he}`, () => {
        state.pendingPoint = null;
        map.getContainer().style.cursor = "";
      });
    })
  );
  $("tab-gaps").querySelectorAll("[data-verify]").forEach((b) =>
    b.addEventListener("click", () => {
      state.overrides.edited.push({ id: b.dataset.verify });
      saveOverrides();
      rebuild();
    })
  );
  $("export-overrides").addEventListener("click", () => download(`overrides.json`, JSON.stringify(state.overrides, null, 2), "application/json"));
  $("import-overrides").addEventListener("change", async (event) => {
    const file = event.target.files[0];
    if (!file) return;
    state.overrides = { added: [], removed: [], edited: [], links: [], ...JSON.parse(await file.text()) };
    saveOverrides();
    rebuild();
  });
  $("reset-overrides")?.addEventListener("click", () => {
    state.overrides = { added: [], removed: [], edited: [], links: [] };
    saveOverrides();
    rebuild();
  });
}

// ---------- actions ----------
function select(id) {
  state.selected = id;
  const entity = state.byId.get(id);
  if (entity) map.panTo([entity.lat, entity.lng]);
  drawPoints();
  drawLinks();
  renderEntity();
  if (state.mode === "system") renderSystem();
  else showTab("entity");
}

function banner(html, onClose) {
  const el = $("sim-banner");
  el.hidden = false;
  el.innerHTML = `<div style="flex:1">${html}</div><button id="banner-close">סגירה</button>`;
  $("banner-close").addEventListener("click", () => {
    el.hidden = true;
    onClose?.();
  });
}

function runSimulation(id) {
  state.simulation = simulateFailure(state.twin, id);
  const sim = state.simulation;
  drawPoints();
  if (state.mode === "system") {
    renderSystem();
    return;
  }
  const top = sim.affected
    .filter((r) => r.entity.tier === "critical" || r.entity.tier === "high")
    .slice(0, 4)
    .map((r) => `${esc(r.entity.name)} (${STATUS_HE[r.status]})`)
    .join(", ");
  banner(
    `<b>אם ${esc(sim.source.name)} נופלת:</b> ${fmt(sim.failed)} מושבתות, ${fmt(sim.degraded)} מושפעות` +
      `${sim.residentsEstimate ? `, כ-${fmt(Math.round(sim.residentsEstimate / 100) * 100)} תושבים באזורים המושפעים (הערכה)` : ""}.` +
      `${top ? `<br><span class="muted">בולטות: ${top}</span>` : ""}`,
    () => {
      state.simulation = null;
      drawPoints();
    }
  );
}

function openAddDialog(latlng) {
  map.getContainer().style.cursor = "";
  $("sim-banner").hidden = true;
  $("add-where").textContent = `מיקום: ${latlng.lat.toFixed(5)}, ${latlng.lng.toFixed(5)}`;
  $("add-dialog").showModal();
}

$("add-type").innerHTML = TYPES.map((t) => `<option value="${t.id}">${esc(t.he)}</option>`).join("");
$("add-form").addEventListener("submit", (event) => {
  const point = state.pendingPoint;
  state.pendingPoint = null;
  if (event.submitter?.value !== "ok" || !point?.lat) return;
  const data = new FormData(event.target);
  state.overrides.added.push({
    id: `manual:${Date.now()}`,
    type: data.get("type"),
    name: data.get("name"),
    detail: data.get("detail") || null,
    lat: point.lat,
    lng: point.lng,
  });
  event.target.reset();
  saveOverrides();
  rebuild();
});

function saveOverrides() {
  store.set(`overrides:${city.id}`, state.overrides);
}

function download(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
$("download-report").addEventListener("click", () => download(`${city.id}-report.md`, renderReport(state.twin, city.name), "text/markdown"));
// A "system" is everything a municipality's twin is built from on top of the
// public data: the answers, the representative's corrections and the area.
// Loading it rebuilds the same twin anywhere.
function systemFile() {
  return {
    kind: "city-twin-system",
    version: 1,
    city: city.id,
    savedAt: new Date().toISOString(),
    answers: state.answers,
    overrides: state.overrides,
    focus: state.focus,
  };
}
$("download-system").addEventListener("click", () => download(`${city.id}-system.json`, JSON.stringify(systemFile(), null, 2), "application/json"));
$("back-to-setup").addEventListener("click", () => setMode("setup"));
$("load-system").addEventListener("change", async (event) => {
  const file = event.target.files[0];
  if (!file) return;
  try {
    const system = JSON.parse(await file.text());
    if (system.kind !== "city-twin-system") throw new Error("זה לא קובץ מערכת");
    if (system.city !== city.id) throw new Error(`הקובץ שייך לעיר אחרת (${system.city})`);
    state.answers = { ...defaultAnswers(), ...system.answers };
    state.overrides = { added: [], removed: [], edited: [], links: [], ...system.overrides };
    state.focus = system.focus ?? null;
    store.set(`answers:${city.id}`, state.answers);
    saveOverrides();
    renderQuestionnaire();
    rebuild();
    fitScope();
    setMode("system");
  } catch (error) {
    $("load-system").insertAdjacentHTML("afterend", `<p class="error">${esc(error.message)}</p>`);
  }
});

// ---------- the finished system ----------
function renderSystem() {
  const pane = $("tab-system");
  const twin = state.twin;
  const tiers = { critical: 0, high: 0, medium: 0, low: 0 };
  for (const e of twin.entities) tiers[e.tier] += 1;
  const ranked = [...twin.entities].sort((a, b) => b.criticality - a.criticality);
  const corrections = state.overrides.added.length + state.overrides.removed.length + state.overrides.edited.length;
  const sources = new Set(twin.entities.map((e) => e.source?.dataset).filter((d) => d && d !== "manual" && d !== "manual-seed"));
  const missing = twin.gaps.filter((g) => g.kind === "missing-layer");
  const sim = state.simulation;
  const selected = state.byId.get(state.selected);

  const tile = (tier) =>
    `<div class="tile ${tier}"><b>${fmt(tiers[tier])}</b><span>${TIER_HE[tier]}</span></div>`;

  const options = ranked
    .slice(0, 20)
    .map((e) => `<option value="${esc(e.id)}" ${sim?.source.id === e.id ? "selected" : ""}>${esc(e.name)} · ${esc(TYPE[e.type].he)}</option>`)
    .join("");

  let result = "";
  if (sim) {
    const groups = {};
    for (const row of sim.affected) {
      const key = `${row.status}:${row.entity.type}`;
      (groups[key] ??= { status: row.status, type: row.entity.type, items: [] }).items.push(row.entity);
    }
    const groupRows = Object.values(groups)
      .sort((a, b) => (a.status === b.status ? b.items.length - a.items.length : a.status === "failed" ? -1 : 1))
      .map(
        (g) => `<li><span class="status ${g.status}">${STATUS_HE[g.status]}</span> ${fmt(g.items.length)} × ${esc(TYPE[g.type].he)}
          <span class="muted">${g.items.slice(0, 3).map((e) => esc(e.name)).join(", ")}${g.items.length > 3 ? "…" : ""}</span></li>`
      )
      .join("");
    const notify = new Map();
    for (const type of [sim.source.type, ...sim.affected.map((r) => r.entity.type)]) {
      const who = RESPONDERS[type];
      if (who) notify.set(who, [...(notify.get(who) ?? []), TYPE[type].he]);
    }
    const notifyRows = [...notify.entries()]
      .map(([who, types]) => `<li><b>${esc(who)}</b> <span class="muted">· ${esc([...new Set(types)].join(", "))}</span></li>`)
      .join("");
    result = `
      <div class="result">
        <p><b>אם ${esc(sim.source.name)} נופלת:</b> ${fmt(sim.failed)} נכסים מושבתים ו-${fmt(sim.degraded)} מושפעים${
          sim.residentsEstimate ? `, כ-${fmt(Math.round(sim.residentsEstimate / 100) * 100)} תושבים באזורים המושפעים (הערכה)` : ""
        }.</p>
        ${groupRows ? `<ul class="list">${groupRows}</ul>` : '<p class="muted">אין נכסים תלויים במפה.</p>'}
        <h4>מי צריך לדעת</h4>
        <ul class="list">${notifyRows}</ul>
        <button id="sys-clear" type="button">ניקוי התרחיש</button>
      </div>`;
  }

  const selectedCard = selected
    ? `<div class="card">
        <p><b>${esc(selected.name)}</b> <span class="tier ${selected.tier}">${selected.criticality}</span></p>
        <p class="muted">${esc(TYPE[selected.type].he)}${selected.detail ? ` · ${esc(selected.detail)}` : ""}</p>
        <ul class="factors">${selected.factors
          .slice(1)
          .sort((a, b) => b.delta - a.delta)
          .slice(0, 3)
          .map((f) => `<li>${esc(f.label)}</li>`)
          .join("")}</ul>
        <p class="muted">תלויה ב-${fmt(twin.links.filter((l) => l.to === selected.id).length)} · מזינה ${fmt(twin.links.filter((l) => l.from === selected.id).length)}</p>
        <button class="primary" id="sys-sim-selected" type="button">מה אם תיפול?</button>
      </div>`
    : `<p class="muted">לחצו על נכס במפה.</p>`;

  pane.innerHTML = `
    <div class="sys-head">
      <span class="pill">פעילה</span>
      <h2>תאום דיגיטלי · ${esc(city.name)}</h2>
      <p class="muted">${esc(state.focus ? `${city.focus.label}, ${fmt(state.focus.radius)} מ'` : "כל העיר")} · נבנתה מ-${fmt(sources.size)} מאגרים ציבוריים${
        corrections ? ` ו-${fmt(corrections)} תיקוני נציג` : ""
      }</p>
    </div>

    <h3>תמונת מצב</h3>
    <div class="tiles">${tile("critical")}${tile("high")}${tile("medium")}${tile("low")}</div>

    <h3>תרחיש כשל</h3>
    <div class="scenario">
      <label for="sys-scenario" class="muted">בחרו נכס ובדקו מה ייפגע אם ייפול</label>
      <div class="row-inline">
        <select id="sys-scenario">${options}</select>
        <button class="primary" id="sys-run" type="button">הרצה</button>
      </div>
    </div>
    ${result}

    <h3>נכס נבחר</h3>
    ${selectedCard}

    <h3>הנכסים הקריטיים</h3>
    <ol class="ranked">${ranked
      .slice(0, 8)
      .map((e) => `<li><button class="link" data-select="${esc(e.id)}">${esc(e.name)}</button> <span class="tier ${e.tier}">${e.criticality}</span></li>`)
      .join("")}</ol>

    <h3>מה עוד חסר בתמונה</h3>
    <p class="muted">${
      missing.length
        ? `${fmt(missing.length)} שכבות עדיין חסרות (${missing
            .slice(0, 4)
            .map((g) => esc(TYPE[g.type].he))
            .join(", ")}${missing.length > 4 ? " ועוד" : ""}). עד שיושלמו, הציונים והתרחישים הם הערכה.`
        : "כל השכבות הצפויות קיימות."
    }</p>`;

  bindSelectLinks(pane);
  $("sys-run").addEventListener("click", () => runSimulation($("sys-scenario").value));
  $("sys-sim-selected")?.addEventListener("click", () => runSimulation(selected.id));
  $("sys-clear")?.addEventListener("click", () => {
    state.simulation = null;
    drawPoints();
    renderSystem();
  });
}

function renderScope() {
  const el = $("scope");
  if (!city.focus) {
    el.hidden = true;
    return;
  }
  const f = state.focus;
  el.innerHTML = f
    ? `<b>${esc(city.focus.label)}</b>
       <label for="scope-radius">רדיוס: <span id="scope-value">${fmt(f.radius)}</span> מ'</label>
       <input id="scope-radius" type="range" min="300" max="2000" step="100" value="${f.radius}">
       <span class="muted">${fmt(state.twin.entities.length)} ישויות · ${fmt(state.twin.links.length)} קשרים</span>
       <button id="scope-city" type="button">כל העיר</button>`
    : `<b>כל העיר</b> <span class="muted">${fmt(state.twin.entities.length)} ישויות</span>
       <button id="scope-focus" type="button" class="primary">חזרה ל${esc(city.focus.label)}</button>`;
  $("scope-radius")?.addEventListener("input", (event) => {
    $("scope-value").textContent = fmt(event.target.value);
  });
  $("scope-radius")?.addEventListener("change", (event) => {
    state.focus = { ...state.focus, radius: Number(event.target.value) };
    rebuild();
    fitScope();
  });
  $("scope-city")?.addEventListener("click", () => {
    state.focus = null;
    rebuild();
    fitScope();
  });
  $("scope-focus")?.addEventListener("click", () => {
    state.focus = { ...city.focus };
    rebuild();
    fitScope();
  });
}

function fitScope() {
  if (state.focus) {
    const [lat, lng] = state.focus.center;
    map.fitBounds(L.latLng(lat, lng).toBounds(state.focus.radius * 2.4));
  } else {
    map.setView(city.center, 13);
  }
}

function rebuild() {
  state.twin = buildTwin(state.snapshot, state.answers, state.overrides, { focus: state.focus });
  state.byId = new Map(state.twin.entities.map((e) => [e.id, e]));
  if (state.selected && !state.byId.has(state.selected)) state.selected = null;
  if (state.simulation) state.simulation = simulateFailure(state.twin, state.simulation.source.id);
  renderHeadline();
  renderScope();
  renderOverview();
  renderGaps();
  renderEntity();
  if (state.mode === "system") renderSystem();
  drawLegend();
  drawPoints();
  drawLinks();
}

// Re-color the map when the viewer switches theme.
window.matchMedia?.("(prefers-color-scheme: dark)").addEventListener?.("change", () => state.twin && (drawLegend(), drawPoints(), drawLinks()));

async function start() {
  $("city-name").textContent = `· ${city.name}`;
  renderQuestionnaire();
  drawRoads();
  const response = await fetch(new URL(`../data/${city.id}/snapshot.json`, import.meta.url));
  state.snapshot = await response.json();
  rebuild();
  fitScope();
  setMode(state.mode);
}

start().catch((error) => {
  $("headline").innerHTML = `<span style="color:var(--critical)">טעינת הנתונים נכשלה: ${esc(error.message)}. הריצו npm run fetch.</span>`;
});
