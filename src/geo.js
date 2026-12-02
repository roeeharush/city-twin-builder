// Geometry helpers. Plain ES modules with no dependencies, so the same code runs
// in Node (the build) and in the browser (the viewer).

const RAD = Math.PI / 180;

// Israeli Transverse Mercator (ITM, EPSG:2039) on the GRS80 ellipsoid.
// The datum shift between Israel 1993 and WGS84 is a few meters, which is below
// the precision a city twin needs, so it is ignored here.
const ITM = {
  a: 6378137,
  f: 1 / 298.257222101,
  k0: 1.0000067,
  lat0: (31 + 44 / 60 + 3.817 / 3600) * RAD,
  lon0: (35 + 12 / 60 + 16.261 / 3600) * RAD,
  fe: 219529.584,
  fn: 626907.39,
};

function meridianArc(phi, a, e2) {
  const e4 = e2 * e2;
  const e6 = e4 * e2;
  return (
    a *
    ((1 - e2 / 4 - (3 * e4) / 64 - (5 * e6) / 256) * phi -
      ((3 * e2) / 8 + (3 * e4) / 32 + (45 * e6) / 1024) * Math.sin(2 * phi) +
      ((15 * e4) / 256 + (45 * e6) / 1024) * Math.sin(4 * phi) -
      ((35 * e6) / 3072) * Math.sin(6 * phi))
  );
}

/** ITM easting/northing (meters) -> [lat, lng] in degrees. */
export function itmToWgs84(easting, northing) {
  const { a, f, k0, lat0, lon0, fe, fn } = ITM;
  const e2 = f * (2 - f);
  const ep2 = e2 / (1 - e2);
  const m = meridianArc(lat0, a, e2) + (northing - fn) / k0;
  const mu = m / (a * (1 - e2 / 4 - (3 * e2 * e2) / 64 - (5 * e2 ** 3) / 256));
  const e1 = (1 - Math.sqrt(1 - e2)) / (1 + Math.sqrt(1 - e2));
  const phi1 =
    mu +
    ((3 * e1) / 2 - (27 * e1 ** 3) / 32) * Math.sin(2 * mu) +
    ((21 * e1 * e1) / 16 - (55 * e1 ** 4) / 32) * Math.sin(4 * mu) +
    ((151 * e1 ** 3) / 96) * Math.sin(6 * mu) +
    ((1097 * e1 ** 4) / 512) * Math.sin(8 * mu);

  const sin1 = Math.sin(phi1);
  const cos1 = Math.cos(phi1);
  const tan1 = Math.tan(phi1);
  const c1 = ep2 * cos1 * cos1;
  const t1 = tan1 * tan1;
  const n1 = a / Math.sqrt(1 - e2 * sin1 * sin1);
  const r1 = (a * (1 - e2)) / (1 - e2 * sin1 * sin1) ** 1.5;
  const d = (easting - fe) / (n1 * k0);

  const lat =
    phi1 -
    ((n1 * tan1) / r1) *
      ((d * d) / 2 -
        ((5 + 3 * t1 + 10 * c1 - 4 * c1 * c1 - 9 * ep2) * d ** 4) / 24 +
        ((61 + 90 * t1 + 298 * c1 + 45 * t1 * t1 - 252 * ep2 - 3 * c1 * c1) * d ** 6) / 720);
  const lng =
    lon0 +
    (d -
      ((1 + 2 * t1 + c1) * d ** 3) / 6 +
      ((5 - 2 * c1 + 28 * t1 - 3 * c1 * c1 + 8 * ep2 + 24 * t1 * t1) * d ** 5) / 120) /
      cos1;

  return [lat / RAD, lng / RAD];
}

/**
 * Reads a coordinate pair whose system is not stated. Open data mixes WGS84
 * degrees and ITM meters, and some feeds put ITM northing in a "lat" column.
 * Returns [lat, lng] or null when the pair cannot be read.
 */
export function toLatLng(x, y) {
  const a = Number(x);
  const b = Number(y);
  if (!Number.isFinite(a) || !Number.isFinite(b) || (a === 0 && b === 0)) return null;
  // Degrees: Israel spans roughly lat 29-34, lng 34-36.
  if (Math.abs(a) <= 90 && Math.abs(b) <= 180) {
    if (a >= 29 && a <= 34 && b >= 34 && b <= 36) return [a, b];
    if (b >= 29 && b <= 34 && a >= 34 && a <= 36) return [b, a];
    return null;
  }
  // ITM: easting 100k-300k, northing 350k-800k, in either order.
  if (a >= 100000 && a <= 300000 && b >= 350000 && b <= 800000) return itmToWgs84(a, b);
  if (b >= 100000 && b <= 300000 && a >= 350000 && a <= 800000) return itmToWgs84(b, a);
  return null;
}

/** Great-circle distance in meters. */
export function distance(a, b) {
  const dLat = (b.lat - a.lat) * RAD;
  const dLng = (b.lng - a.lng) * RAD;
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(h));
}

/** bbox = [[south, west], [north, east]] */
export function inBbox(lat, lng, bbox) {
  const [[s, w], [n, e]] = bbox;
  return lat >= s && lat <= n && lng >= w && lng <= e;
}

/** A square grid cell id of roughly `meters` on a side, for aggregating dense layers. */
export function cellOf(lat, lng, meters) {
  const dLat = meters / 111320;
  const dLng = meters / (111320 * Math.cos(lat * RAD));
  return `${Math.floor(lat / dLat)}:${Math.floor(lng / dLng)}`;
}
