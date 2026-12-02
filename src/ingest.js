// Ingestion: pulls each configured public dataset, reads its coordinates in
// whatever system they come in, keeps what falls inside the city, and turns
// every record into an entity that remembers where it came from.

import { TYPE } from "../model/types.js";
import { cellOf, distance, inBbox, toLatLng } from "./geo.js";

// Coordinate columns seen in Israeli open data, tried in this order.
const COORD_FIELDS = [
  ["lat", "lon"],
  ["Geo_Lat", "Geo_Lon"],
  ["X_ITM", "Y_ITM"],
  ["E_ORD", "N_ORD"],
  ["X", "Y"],
  ["x", "y"],
];

const PAGE = 10000;

async function getJson(url, fetchImpl) {
  const response = await fetchImpl(url, { headers: { "User-Agent": "city-twin-builder/0.1" } });
  if (!response.ok) throw new Error(`HTTP ${response.status} for ${url}`);
  const body = await response.json();
  if (!body.success) throw new Error(`CKAN error for ${url}: ${JSON.stringify(body.error)}`);
  return body.result;
}

function hasCoordinates(fieldIds) {
  return COORD_FIELDS.some(([a, b]) => fieldIds.includes(a) && fieldIds.includes(b));
}

/** Finds the first datastore resource of a package that carries coordinates. */
export async function discoverResource(ckan, packageId, fetchImpl = fetch) {
  const pkg = await getJson(`${ckan}/package_show?id=${encodeURIComponent(packageId)}`, fetchImpl);
  const candidates = pkg.resources
    .filter((r) => r.datastore_active)
    .sort((a, b) => (a.format === "CSV" ? -1 : 0) - (b.format === "CSV" ? -1 : 0));
  for (const resource of candidates) {
    const probe = await getJson(`${ckan}/datastore_search?limit=1&resource_id=${resource.id}`, fetchImpl);
    if (hasCoordinates(probe.fields.map((f) => f.id))) {
      return { id: resource.id, name: resource.name, publisher: pkg.organization?.title, title: pkg.title };
    }
  }
  throw new Error(`No datastore resource with coordinates in package ${packageId}`);
}

/** Every record of a resource, page by page. */
export async function fetchRecords(ckan, resourceId, filters, fetchImpl = fetch) {
  const records = [];
  for (let offset = 0; ; offset += PAGE) {
    const params = new URLSearchParams({ resource_id: resourceId, limit: String(PAGE), offset: String(offset) });
    if (filters) params.set("filters", JSON.stringify(filters));
    const page = await getJson(`${ckan}/datastore_search?${params}`, fetchImpl);
    records.push(...page.records);
    if (page.records.length < PAGE || records.length >= page.total) return records;
  }
}

/** [lat, lng] of a record, or null. */
export function coordinatesOf(record) {
  for (const [a, b] of COORD_FIELDS) {
    if (record[a] == null || record[b] == null) continue;
    const point = toLatLng(record[a], record[b]);
    if (point) return point;
  }
  return null;
}

/**
 * Turns the records of one source into entities. Pure: no network, so it is
 * tested directly and reused by the viewer.
 */
export function normalize(source, records, city, meta = {}) {
  const stats = { fetched: records.length, accepted: 0, filtered: 0, noCoordinates: 0, outsideCity: 0, unnamed: 0 };
  const provenance = {
    dataset: source.package,
    resource: meta.id ?? source.resource ?? null,
    publisher: source.publisher ?? meta.publisher ?? null,
    url: `https://data.gov.il/dataset/${source.package}`,
  };
  const points = [];

  for (const record of records) {
    if (source.filter && !source.filter(record)) {
      stats.filtered += 1;
      continue;
    }
    const point = coordinatesOf(record);
    if (!point) {
      stats.noCoordinates += 1;
      continue;
    }
    if (!inBbox(point[0], point[1], city.bbox)) {
      stats.outsideCity += 1;
      continue;
    }
    points.push({ record, lat: point[0], lng: point[1] });
  }

  let entities;
  if (source.aggregate) {
    const cells = new Map();
    for (const { record, lat, lng } of points) {
      const key = cellOf(lat, lng, source.aggregate.meters);
      const cell = cells.get(key) ?? { lat: 0, lng: 0, count: 0, sum: 0 };
      cell.lat += lat;
      cell.lng += lng;
      cell.count += 1;
      cell.sum += source.aggregate.sum ? source.aggregate.sum(record) : 0;
      cells.set(key, cell);
    }
    entities = [...cells.entries()].map(([key, cell]) => ({
      id: `${source.id}:${key}`,
      type: source.type,
      name: `${source.aggregate.label} · ${cell.count}`,
      detail: source.aggregate.sum ? `${cell.sum} ${source.aggregate.sumLabel}` : `אשכול של ${cell.count} פריטים`,
      lat: cell.lat / cell.count,
      lng: cell.lng / cell.count,
      count: cell.count,
      ...(source.aggregate.sum ? { units: cell.sum } : {}),
      aggregated: true,
      source: provenance,
      confidence: "public-data",
    }));
  } else {
    entities = points.map(({ record, lat, lng }, index) => {
      const raw = source.name ? source.name(record) : null;
      const name = raw && String(raw).trim() ? String(raw).trim() : null;
      if (!name) stats.unnamed += 1;
      return {
        id: `${source.id}:${record._id ?? index}`,
        type: source.type,
        name: name ?? `${TYPE[source.type].he} ללא שם`,
        detail: source.detail ? source.detail(record) || null : null,
        lat,
        lng,
        source: provenance,
        confidence: name ? "public-data" : "public-data-unnamed",
      };
    });
  }

  // Several records can describe one asset (four signal heads of one junction).
  // `dedupe` merges same-named records that stand within that many meters
  // (any name, with `dedupeAnyName`: one station listed twice under two names).
  if (source.dedupe && !source.aggregate) {
    const kept = [];
    for (const entity of entities) {
      const twin = kept.find((k) => (source.dedupeAnyName || k.name === entity.name) && distance(k, entity) <= source.dedupe);
      if (twin) {
        twin.merged = (twin.merged ?? 1) + 1;
        stats.merged = (stats.merged ?? 0) + 1;
      } else kept.push(entity);
    }
    entities = kept;
  }

  stats.accepted = points.length;
  stats.entities = entities.length;
  return { entities, stats, provenance };
}

/** Pulls every source of a city. Failures are reported, never fatal. */
export async function ingestCity(city, { fetchImpl = fetch, log = () => {} } = {}) {
  const entities = [];
  const report = [];

  for (const source of city.sources) {
    const started = Date.now();
    try {
      const meta = source.resource
        ? { id: source.resource, publisher: source.publisher }
        : await discoverResource(city.ckan, source.package, fetchImpl);
      const records = await fetchRecords(city.ckan, meta.id, source.filters, fetchImpl);
      const result = normalize(source, records, city, meta);
      entities.push(...result.entities);
      report.push({ source: source.id, type: source.type, ok: true, ...result.provenance, ...result.stats, ms: Date.now() - started });
      log(`✓ ${source.id}: ${result.stats.entities} entities (${result.stats.fetched} records)`);
    } catch (error) {
      report.push({ source: source.id, type: source.type, ok: false, dataset: source.package, error: String(error.message ?? error) });
      log(`✗ ${source.id}: ${error.message ?? error}`);
    }
  }

  for (const seed of city.seeds ?? []) {
    entities.push({
      id: seed.id,
      type: seed.type,
      name: seed.name,
      detail: seed.note ?? null,
      lat: seed.lat,
      lng: seed.lng,
      source: { dataset: "manual-seed", publisher: "הזנה ידנית", url: null },
      confidence: "manual-seed",
    });
  }

  return { city: city.id, fetchedAt: new Date().toISOString(), entities, report };
}
