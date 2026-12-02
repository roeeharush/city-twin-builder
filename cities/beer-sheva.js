// Beer Sheva: the example city. Everything here is public data the system finds
// on data.gov.il; the city needs to send nothing for the first build.
//
// A source names a CKAN package (the resource is discovered: the first one with
// a datastore and coordinate fields), the entity type its records become, and
// how to read a name. `aggregate` folds a dense layer (thousands of lamp posts)
// into grid cells, so the twin stays readable and the graph stays small.

export default {
  id: "beer-sheva",
  name: "באר שבע",
  // Municipal boundary with a little padding; records outside it are rejected
  // and reported as data-quality findings.
  bbox: [
    [31.195, 34.72],
    [31.31, 34.87],
  ],
  center: [31.2525, 34.7915],
  // The first view: a small area a person can read at a glance, with the core
  // types only. The whole city stays one click away.
  focus: {
    label: "סביב סורוקה",
    center: [31.2589, 34.8014],
    radius: 500,
    types: ["hospital", "academic", "school", "clinic", "traffic-light", "siren", "cell-site", "residential", "shelter"],
    // Always shown, the nearest one only, even outside the radius: the area
    // depends on it.
    nearest: ["fire-station"],
  },
  ckan: "https://data.gov.il/api/3/action",
  organization: "beer-sheva",
  sources: [
    // --- Municipal open data (עיריית באר שבע) ---
    { id: "shelters", package: "shelters-br7", type: "shelter", name: (r) => `מקלט ${r.name ?? ""}`.trim() },
    { id: "traffic-lights", package: "light-traffics-br7", type: "traffic-light", name: (r) => `צומת מרומזר ${r.LightNumbe ?? ""}`.trim(), dedupe: 120 },
    { id: "sirens", package: "sirens-br7", type: "siren", name: (r) => `צופר ${r.Name ?? ""}`.trim(), detail: (r) => [r.Address, r.Neiborhood].filter(Boolean).join(" · ") },
    { id: "cameras", package: "cameras-br7", type: "camera", name: (r) => `מצלמה ${r.location ?? r.Id ?? ""}`.trim() },
    { id: "health", package: "health-br7", type: "clinic", name: (r) => r.name, detail: (r) => [r.HMOname, r.address].filter(Boolean).join(" · ") },
    { id: "education", package: "education-br7", type: "school", name: (r) => r.Institutio, detail: (r) => [r.type, r.ADDRESS].filter(Boolean).join(" · ") },
    { id: "daycares", package: "daycares-br7", type: "school", name: (r) => r.name, detail: (r) => ["מעון יום", r.address].filter(Boolean).join(" · ") },
    { id: "community-centers", package: "community-centers-br7", type: "community-center", name: (r) => r.Name, detail: (r) => r.Address },
    { id: "elderly-clubs", package: "elderly-social-clubs-br7", type: "community-center", name: (r) => `מועדון ${r.name ?? ""}`.trim(), detail: (r) => r.address },
    { id: "gas-stations", package: "gas-stations-br7", type: "gas-station", name: (r) => `תחנת דלק ${r.Name ?? ""}`.trim(), detail: (r) => r.firma },
    { id: "hydrants", package: "fire_hydrants-br7", type: "hydrant", aggregate: { meters: 400, label: "ברזי כיבוי" } },
    { id: "street-lights", package: "street-light-br7", type: "street-lighting", aggregate: { meters: 500, label: "עמודי תאורה" } },
    {
      id: "buildings",
      package: "buildings-br7",
      type: "residential",
      filter: (r) => r.Used === "מגורים",
      aggregate: { meters: 500, label: "מבני מגורים", sum: (r) => Number(r.appartment) || 0, sumLabel: "דירות" },
    },

    // --- National open data (government ministries) ---
    {
      id: "fire-stations",
      package: "israel_fire_rescue_stations",
      resource: "7f3009dd-b299-462c-8a6d-9c645b68059f", // the 2026 list
      publisher: "כבאות והצלה לישראל",
      type: "fire-station",
      dedupe: 50,
      dedupeAnyName: true,
      name: (r) => `תחנת כיבוי ${String(r.Station ?? "").trim()}`,
      detail: (r) => [r.Station_Type, r.Address].filter(Boolean).join(" · "),
    },
    {
      id: "antennas",
      package: "antennaactive",
      publisher: "המשרד להגנת הסביבה",
      filters: { "רשות מקומית": "באר שבע" },
      type: "cell-site",
      name: (r) => `אתר סלולרי ${r["חברה"] ?? ""} ${r["מס' אתר"] ?? ""}`.trim(),
      detail: (r) => [r["סוג אתר"], r["כתובת האתר"]].filter(Boolean).join(" · "),
    },
    {
      id: "academic",
      package: "academic",
      publisher: "המרכז למיפוי ישראל",
      filters: { SETL_NAME: "באר שבע" },
      type: "academic",
      name: (r) => r.NAME,
    },
  ],

  // Facilities that no public dataset lists with coordinates. Each one is a
  // manual seed: a real place whose location was checked by hand, marked as
  // such, so the representative can confirm or move it.
  seeds: [
    {
      id: "seed-soroka",
      type: "hospital",
      name: "מרכז רפואי סורוקה",
      lat: 31.2589,
      lng: 34.8014,
      note: "מיקום מאומת ידנית (דמו TWINSHIELD). מרכז טראומה לפי משרד הבריאות, ללא קואורדינטות במאגר.",
    },
  ],
};
