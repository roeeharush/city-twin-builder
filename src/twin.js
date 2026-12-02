// The enrichment engine: takes the entities the ingestion found and the
// municipality's questionnaire answers, and adds what public data does not
// carry: the links between entities, a criticality score for each, and an
// honest list of what is still missing.
//
// Every link and every score carries the rule or the answer that produced it,
// so a representative sitting with the city can check and correct each one.

import { QUESTIONS, profileFromAnswers } from "../model/questionnaire.js";
import { DATA_OWNER, EXPECTED, FEEDS, TYPE, TYPES, linkKind } from "../model/types.js";
import { distance } from "./geo.js";

// Facilities whose links follow a radius on the ground rather than "nearest one".
// [radius key, max links per consumer]
const RADIUS_RULES = {
  camera: { "traffic-light": ["camera", 2] },
  "traffic-light": { hospital: ["congestion", 4], "fire-station": ["congestion", 4], mda: ["congestion", 4] },
  shelter: "shelter",
  siren: "siren",
  hydrant: "hydrant",
  "cell-site": "cell",
};

// Aggregated cells are wider than their centroid: reach the cell's edge.
const CELL_REACH = 250;

const AVG_HOUSEHOLD = 3.1; // CBS average household size, used for estimates only.

const round = (value) => Math.round(value);

function bySector(profile) {
  return (entity) => {
    const type = TYPE[entity.type];
    if (!type) return false;
    return type.sector === "residential" || profile.sectors.has(type.sector);
  };
}

/** Applies the representative's corrections on top of the automatic build. */
export function applyOverrides(entities, overrides = {}) {
  const removed = new Set(overrides.removed ?? []);
  const edited = new Map((overrides.edited ?? []).map((e) => [e.id, e]));
  const result = entities
    .filter((e) => !removed.has(e.id))
    .map((e) => (edited.has(e.id) ? { ...e, ...edited.get(e.id), confidence: "verified-manual" } : e));
  for (const added of overrides.added ?? []) {
    result.push({ confidence: "manual", source: { dataset: "manual", publisher: "נציג הרשות", url: null }, ...added });
  }
  return result;
}

function nearest(consumer, providers, maxMeters, count = 1) {
  const found = [];
  for (const provider of providers) {
    if (provider.id === consumer.id) continue;
    const meters = distance(consumer, provider);
    if (meters <= maxMeters) found.push({ provider, meters });
  }
  found.sort((a, b) => a.meters - b.meters);
  return found.slice(0, count);
}

/** Builds entity-level links from the type model and spatial rules. */
export function buildLinks(entities, profile) {
  const byType = new Map();
  for (const entity of entities) {
    if (!byType.has(entity.type)) byType.set(entity.type, []);
    byType.get(entity.type).push(entity);
  }

  const links = [];
  const unresolved = new Map(); // "from->to" -> consumers waiting for a missing provider type

  for (const [fromType, targets] of Object.entries(FEEDS)) {
    for (const toType of targets) {
      const consumers = byType.get(toType);
      if (!consumers?.length) continue;
      const providers = byType.get(fromType);
      const kind = linkKind(fromType, toType);

      if (!providers?.length) {
        if (TYPE[fromType] && EXPECTED.includes(fromType)) {
          const key = `${fromType}->${toType}`;
          unresolved.set(key, { from: fromType, to: toType, kind, consumers: consumers.length });
        }
        continue;
      }

      // Remote management only counts where the questionnaire says it exists.
      if (kind === "network" && !profile.networkLinks.includes(toType) && ["camera", "traffic-light", "shelter"].includes(toType)) {
        continue;
      }

      const ruleOfType = RADIUS_RULES[fromType];
      const rule = typeof ruleOfType === "string" ? [ruleOfType, 3] : ruleOfType?.[toType];

      for (const consumer of consumers) {
        let matches;
        let why;
        if (rule) {
          const [key, max] = rule;
          const reach = profile.radius[key] + (consumer.aggregated ? CELL_REACH : 0);
          matches = nearest(consumer, providers, reach, max);
          why = `בטווח ${round(profile.radius[key])} מ'`;
        } else {
          matches = nearest(consumer, providers, profile.radius.nearest, 1);
          why = "הספק הקרוב ביותר מסוגו";
        }
        for (const { provider, meters } of matches) {
          links.push({ from: provider.id, to: consumer.id, kind, meters: round(meters), rule: why, confidence: "inferred" });
        }
      }
    }
  }

  return { links, unresolved: [...unresolved.values()] };
}

// How much a dependent counts toward its provider's criticality, by link kind.
// Protection overlaps (several sirens and shelters cover the same block), so a
// dependent reached only by protection counts for less than one that would fail.
const KIND_WEIGHT = { supply: 1, network: 0.7, access: 0.5, operational: 0.5, protection: 0.25 };

/**
 * Everything that depends on an entity, with the weight of the strongest link
 * that reaches it. Only a supply link carries a failure onward (a consumer
 * without power fails, and so do the ones it feeds); the other kinds degrade
 * the consumer and stop there, the same rule the failure simulation uses.
 */
function downstream(id, out) {
  const weight = new Map();
  const depth = new Map([[id, 0]]);
  const queue = [id];
  while (queue.length) {
    const current = queue.shift();
    if (depth.get(current) >= 3) continue;
    for (const link of out.get(current) ?? []) {
      if (link.to === id) continue;
      const w = KIND_WEIGHT[link.kind] ?? 0.5;
      if ((weight.get(link.to) ?? 0) >= w) continue;
      weight.set(link.to, w);
      if (link.kind === "supply" && !depth.has(link.to)) {
        depth.set(link.to, depth.get(current) + 1);
        queue.push(link.to);
      }
    }
  }
  return weight;
}

/** Criticality 0-100 with the factors that produced it. */
export function scoreEntities(entities, links, profile) {
  const out = new Map();
  for (const link of links) {
    if (!out.has(link.from)) out.set(link.from, []);
    out.get(link.from).push(link);
  }
  const byId = new Map(entities.map((e) => [e.id, e]));

  return entities.map((entity) => {
    const type = TYPE[entity.type];
    const factors = [{ label: `משקל בסיס לסוג: ${type.he}`, delta: type.base }];
    let score = type.base;

    const sectorWeight = profile.sectorWeight[type.sector];
    if (sectorWeight) {
      const delta = round(score * (sectorWeight - 1));
      score += delta;
      factors.push({ label: `תרחיש האיום (${profile.answers.threat}) מדגיש את תחום ${type.sector}`, delta });
    }

    const reach = downstream(entity.id, out);
    const weighted = [...reach.values()].reduce((sum, w) => sum + w, 0);
    if (reach.size) {
      const delta = Math.min(20, round(5 * Math.log2(1 + weighted)));
      score += delta;
      factors.push({ label: `${reach.size} ישויות תלויות בה (משוקלל לפי סוג הקשר: ${weighted.toFixed(1)})`, delta });
    }

    const units = [...reach.entries()].reduce((sum, [id, w]) => sum + (byId.get(id)?.units ?? 0) * w, 0) + (entity.units ?? 0);
    if (units >= 1) {
      const delta = Math.min(15, round(units / 600));
      score += delta;
      const residents = Math.round((units * AVG_HOUSEHOLD) / 100) * 100;
      factors.push({ label: `כ-${residents.toLocaleString("he-IL")} תושבים מושפעים (הערכה משוקללת)`, delta });
    }

    const supplies = (out.get(entity.id) ?? []).some((link) => link.kind === "supply");
    if (supplies && profile.supplyWeight !== 1) {
      const delta = round(score * (profile.supplyWeight - 1));
      score += delta;
      factors.push({ label: "כיסוי גנרטורים במתקנים התלויים (לפי השאלון)", delta });
    }

    if (profile.networkLinks.includes(entity.type)) {
      const delta = profile.answers.threat === "cyber" ? 8 : 4;
      score += delta;
      factors.push({ label: "מנוהל מרחוק: חשוף לתקיפה ברשת", delta });
    }

    const final = Math.max(0, Math.min(100, round(score)));
    const tier = final >= 80 ? "critical" : final >= 60 ? "high" : final >= 40 ? "medium" : "low";
    return { ...entity, criticality: final, tier, factors, dependents: reach.size };
  });
}

/** What is still missing, ordered by what matters most. */
export function findGaps({ entities, unresolved, profile, report = [], excluded = new Set() }) {
  const present = new Set(entities.map((e) => e.type));
  const gaps = [];

  for (const typeId of EXPECTED) {
    const type = TYPE[typeId];
    if (!type || (type.sector !== "residential" && !profile.sectors.has(type.sector))) continue;
    if (present.has(typeId) || excluded.has(typeId)) continue;
    const waiting = unresolved.filter((u) => u.from === typeId).reduce((sum, u) => sum + u.consumers, 0);
    gaps.push({
      kind: "missing-layer",
      priority: type.base + Math.min(20, waiting / 50),
      type: typeId,
      title: `חסרה שכבה: ${type.he}`,
      detail: waiting
        ? `${waiting} ישויות תלויות בסוג הזה ואין להן ספק במפה.`
        : "אין מקור ציבורי עם מיקומים לסוג הזה.",
      ask: DATA_OWNER[typeId] ?? "נציג הרשות",
    });
  }

  for (const id of profile.unknowns) {
    gaps.push({ kind: "unanswered", priority: 50, question: id, title: `שאלה ללא תשובה: ${QUESTIONS.find((q) => q.id === id)?.text ?? id}`, detail: "ההערכה משתמשת בברירת מחדל זהירה עד שתתקבל תשובה.", ask: "נציג הרשות" });
  }

  for (const row of report) {
    if (!row.ok) {
      gaps.push({ kind: "source-failed", priority: 40, title: `מקור לא נטען: ${row.source}`, detail: row.error, ask: "בדיקה חוזרת" });
      continue;
    }
    const rejected = (row.outsideCity ?? 0) + (row.noCoordinates ?? 0);
    if (rejected) {
      gaps.push({
        kind: "data-quality",
        priority: 20 + Math.min(20, (rejected / Math.max(1, row.fetched)) * 100),
        title: `איכות נתונים: ${row.source}`,
        detail: `${rejected} מתוך ${row.fetched} רשומות נפסלו (${row.noCoordinates ?? 0} בלי קואורדינטות, ${row.outsideCity ?? 0} מחוץ לעיר).`,
        ask: row.publisher ?? "מפרסם המאגר",
      });
    }
    if (row.unnamed) {
      gaps.push({ kind: "data-quality", priority: 15, title: `רשומות ללא שם: ${row.source}`, detail: `${row.unnamed} רשומות ללא שם מזהה.`, ask: row.publisher ?? "מפרסם המאגר" });
    }
  }

  for (const entity of entities.filter((e) => e.confidence === "manual-seed")) {
    gaps.push({ kind: "verify", priority: 60, entity: entity.id, title: `לאמת: ${entity.name}`, detail: "הוזן ידנית, לא ממאגר ציבורי.", ask: "נציג הרשות" });
  }

  return gaps.sort((a, b) => b.priority - a.priority).map((g) => ({ ...g, priority: round(g.priority) }));
}

/** How much of the expected city the automatic build found by itself. */
export function coverageOf(entities, profile, excluded = new Set()) {
  const expected = EXPECTED.filter(
    (id) => !excluded.has(id) && (TYPE[id].sector === "residential" || profile.sectors.has(TYPE[id].sector))
  );
  const present = expected.filter((id) => entities.some((e) => e.type === id));
  const automatic = entities.filter((e) => e.confidence?.startsWith("public-data")).length;
  return {
    typesExpected: expected.length,
    typesFound: present.length,
    typesMissing: expected.filter((id) => !present.includes(id)),
    typeCoverage: expected.length ? present.length / expected.length : 0,
    entities: entities.length,
    automaticEntities: automatic,
    automaticShare: entities.length ? automatic / entities.length : 0,
  };
}

/**
 * Keeps a small area: the given types within a radius of a center, plus the
 * nearest entity of each `nearest` type wherever it stands. Manual additions
 * inside the radius are always kept.
 */
export function focusEntities(entities, focus) {
  const center = { lat: focus.center[0], lng: focus.center[1] };
  const types = new Set(focus.types);
  const kept = entities.filter(
    (e) => (types.has(e.type) || e.confidence === "manual") && distance(center, e) <= focus.radius
  );
  for (const type of focus.nearest ?? []) {
    const closest = entities
      .filter((e) => e.type === type)
      .sort((a, b) => distance(center, a) - distance(center, b))[0];
    if (closest && !kept.includes(closest)) kept.push(closest);
  }
  return kept;
}

/** The whole build: snapshot + answers (+ corrections) -> twin. */
export function buildTwin(snapshot, answers = {}, overrides = {}, { focus = null } = {}) {
  const profile = profileFromAnswers(answers);
  const all = applyOverrides(snapshot.entities, overrides).filter(bySector(profile));
  const entities = focus ? focusEntities(all, focus) : all;
  // Types left out on purpose by the focus are not gaps: the data exists.
  const present = new Set(entities.map((e) => e.type));
  const excluded = new Set(all.map((e) => e.type).filter((t) => !present.has(t)));
  const { links: inferred, unresolved } = buildLinks(entities, profile);
  const manualLinks = (overrides.links ?? []).map((l) => ({ confidence: "manual", rule: "הוזן ידנית", ...l }));
  const removedLinks = new Set((overrides.removedLinks ?? []).map((l) => `${l.from}->${l.to}`));
  const links = [...inferred.filter((l) => !removedLinks.has(`${l.from}->${l.to}`)), ...manualLinks];
  const scored = scoreEntities(entities, links, profile);
  const gaps = findGaps({ entities: scored, unresolved, profile, report: focus ? [] : snapshot.report, excluded });

  return {
    city: snapshot.city,
    builtAt: new Date().toISOString(),
    dataFetchedAt: snapshot.fetchedAt,
    answers: profile.answers,
    entities: scored,
    links,
    unresolved,
    gaps,
    coverage: coverageOf(scored, profile, excluded),
    focus,
    sources: snapshot.report,
    types: TYPES,
  };
}
