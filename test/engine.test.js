import assert from "node:assert/strict";
import { test } from "node:test";

import { profileFromAnswers } from "../model/questionnaire.js";
import { itmToWgs84, toLatLng } from "../src/geo.js";
import { normalize } from "../src/ingest.js";
import { simulateFailure } from "../src/simulate.js";
import { buildTwin } from "../src/twin.js";

const CITY = { bbox: [[31.195, 34.72], [31.31, 34.87]] };

test("ITM converts to WGS84 at the projection origin and in Beer Sheva", () => {
  // The false origin of EPSG:2039 is, by definition, the projection origin.
  const [lat0, lng0] = itmToWgs84(219529.584, 626907.39);
  assert.ok(Math.abs(lat0 - (31 + 44 / 60 + 3.817 / 3600)) < 1e-7);
  assert.ok(Math.abs(lng0 - (35 + 12 / 60 + 16.261 / 3600)) < 1e-7);
  // A municipal shelter in ITM lands inside Beer Sheva.
  const [lat, lng] = itmToWgs84(181710.58, 574217.79);
  assert.ok(lat > 31.2 && lat < 31.3 && lng > 34.75 && lng < 34.85, `${lat},${lng}`);
});

test("coordinates are read in any order and system, and junk is rejected", () => {
  const degrees = toLatLng(31.25, 34.79);
  assert.deepEqual(degrees, [31.25, 34.79]);
  assert.deepEqual(toLatLng(34.79, 31.25), [31.25, 34.79]);
  const fromItm = toLatLng(574217.79, 181710.58); // northing in the "lat" column
  assert.ok(fromItm[0] > 31.2 && fromItm[0] < 31.3 && fromItm[1] > 34.7 && fromItm[1] < 34.9);
  assert.equal(toLatLng(-1.7976931348623157e308, -1.7976931348623157e308), null);
  assert.equal(toLatLng(0, 0), null);
});

test("normalize keeps the city, reports the rest, aggregates and dedupes", () => {
  const records = [
    { _id: 1, lat: 31.25, lon: 34.79, name: "א" },
    { _id: 2, lat: 31.2501, lon: 34.7901, name: "א" }, // same junction, ~14 m away
    { _id: 3, lat: 32.08, lon: 34.78, name: "תל אביב" }, // outside the city
    { _id: 4, lat: null, lon: null, name: "ללא מיקום" },
  ];
  const source = { id: "t", package: "p", type: "traffic-light", name: (r) => r.name, dedupe: 50 };
  const { entities, stats } = normalize(source, records, CITY);
  assert.equal(entities.length, 1);
  assert.equal(stats.outsideCity, 1);
  assert.equal(stats.noCoordinates, 1);
  assert.equal(stats.merged, 1);

  const dense = Array.from({ length: 20 }, (_, i) => ({ _id: i, lat: 31.25 + i * 0.00001, lon: 34.79, appartment: 2 }));
  const agg = normalize(
    { id: "b", package: "p", type: "residential", aggregate: { meters: 500, label: "מבנים", sum: (r) => r.appartment, sumLabel: "דירות" } },
    dense,
    CITY
  );
  assert.equal(agg.entities.length, 1);
  assert.equal(agg.entities[0].count, 20);
  assert.equal(agg.entities[0].units, 40);
});

test("questionnaire answers change parameters, and each one is traceable", () => {
  const base = profileFromAnswers({});
  const cyber = profileFromAnswers({ threat: "cyber", "traffic-central": "yes", congestion: "high" });
  assert.ok(!base.networkLinks.includes("traffic-light"));
  assert.ok(cyber.networkLinks.includes("traffic-light"));
  assert.ok(cyber.radius.congestion > base.radius.congestion);
  assert.ok(cyber.sectorWeight.comms > 1);
  assert.ok(base.unknowns.includes("generators"));
});

// A tiny city: one substation feeding a hospital and a junction near it, and a
// fire station protecting the hospital.
const snapshot = {
  city: "test",
  fetchedAt: "2026-12-02T00:00:00Z",
  report: [],
  entities: [
    { id: "s", type: "substation", name: "תחנת משנה", lat: 31.25, lng: 34.79, confidence: "public-data" },
    { id: "h", type: "hospital", name: "בית חולים", lat: 31.252, lng: 34.792, confidence: "public-data" },
    { id: "j", type: "traffic-light", name: "צומת", lat: 31.2515, lng: 34.7915, confidence: "public-data" },
    { id: "f", type: "fire-station", name: "כבאות", lat: 31.24, lng: 34.8, confidence: "public-data" },
    { id: "r", type: "residential", name: "מגורים", lat: 31.253, lng: 34.793, units: 1000, aggregated: true, confidence: "public-data" },
  ],
};

test("links follow the type model and the spatial rules", () => {
  const twin = buildTwin(snapshot, {});
  const has = (from, to, kind) => twin.links.some((l) => l.from === from && l.to === to && l.kind === kind);
  assert.ok(has("s", "h", "supply"), "substation supplies the hospital");
  assert.ok(has("s", "j", "supply"), "substation supplies the junction");
  assert.ok(has("j", "h", "access"), "a junction within the congestion radius delays the hospital");
  assert.ok(has("f", "h", "protection"), "the nearest fire station protects the hospital");
  // No police in this city: the dependency is reported, not invented.
  assert.ok(twin.unresolved.some((u) => u.from === "police"));
  assert.ok(twin.gaps.some((g) => g.kind === "missing-layer" && g.type === "police"));
});

test("criticality is explained and reacts to the threat scenario", () => {
  const all = buildTwin(snapshot, { threat: "all" });
  const war = buildTwin(snapshot, { threat: "war" });
  const fireAll = all.entities.find((e) => e.id === "f");
  const fireWar = war.entities.find((e) => e.id === "f");
  assert.ok(fireWar.criticality >= fireAll.criticality);
  assert.ok(fireAll.factors.length >= 2);
  assert.equal(fireAll.factors[0].delta, 85);
});

test("a substation failure cascades through supply and stops at degradation", () => {
  const twin = buildTwin(snapshot, {});
  const sim = simulateFailure(twin, "s");
  const status = Object.fromEntries(sim.affected.map((r) => [r.id, r.status]));
  assert.equal(status.h, "failed");
  assert.equal(status.j, "failed");
  assert.equal(status.r, "failed", "the residential block loses power too");
  assert.ok(sim.residentsEstimate > 0);
});

test("the representative's corrections close gaps and are marked as manual", () => {
  const before = buildTwin(snapshot, {});
  const after = buildTwin(snapshot, {}, {
    added: [{ id: "p", type: "police", name: "משטרה", lat: 31.251, lng: 34.795 }],
    removed: ["j"],
  });
  assert.ok(before.gaps.some((g) => g.type === "police"));
  assert.ok(!after.gaps.some((g) => g.type === "police"));
  assert.ok(!after.entities.some((e) => e.id === "j"));
  assert.equal(after.entities.find((e) => e.id === "p").confidence, "manual");
  assert.ok(after.coverage.automaticShare < 1);
});

test("the focused view keeps a small area and does not report left-out types as gaps", () => {
  const focus = { center: [31.252, 34.792], radius: 300, types: ["hospital", "traffic-light", "residential"], nearest: ["fire-station"] };
  const twin = buildTwin(snapshot, {}, {}, { focus });
  const ids = twin.entities.map((e) => e.id).sort();
  assert.deepEqual(ids, ["f", "h", "j", "r"], "the far fire station is kept as the nearest one; the substation is left out");
  assert.ok(!twin.gaps.some((g) => g.type === "substation"), "the substation exists in the data, so it is not a gap");
});
