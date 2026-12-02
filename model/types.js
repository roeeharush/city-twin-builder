// The generic city model: entity types and the links between them.
//
// Sources:
//  - The type list is the generic list built for Ashdod
//    (generic_city_entity_types_he.csv) plus the types the Beer Sheva demo added
//    (cameras, street lighting, nursing homes, clinics, hydrants).
//  - `feeds` (who depends on whom) is the influence map built for Ashdod
//    (influence_map_he.csv), as it was refined in the TWINSHIELD demo.
//  - `base` is an initial expert criticality weight (0-100) per type. It is a
//    starting point the questionnaire and the city's own representative adjust,
//    not a measured value.
//
// cls: it | ot | iot | comms | service  (the layer an asset belongs to, by the
// kind of system it is: enterprise IT, operational technology, connected
// devices, the telecom network, or a service the city runs for residents).

export const SECTORS = {
  energy: "אנרגיה",
  water: "מים וביוב",
  transport: "תחבורה",
  comms: "תקשורת",
  health: "בריאות",
  emergency: "חירום והצלה",
  government: "שלטון ומוסדות",
  security: "ביטחון",
  industry: "תעשייה",
  education: "חינוך",
  residential: "מגורים",
  leisure: "תיירות ופנאי",
  urban: "תשתיות עירוניות",
};

export const TYPES = [
  // energy
  { id: "power-plant", he: "תחנת כוח", sector: "energy", cls: "ot", base: 95 },
  { id: "substation", he: "תחנת משנה (חשמל)", sector: "energy", cls: "ot", base: 90 },
  { id: "gas-line", he: "קו גז / צנרת דלק", sector: "energy", cls: "ot", base: 80 },
  { id: "fuel-terminal", he: "בית זיקוק / מסוף דלק", sector: "energy", cls: "ot", base: 75 },
  { id: "gas-station", he: "תחנת דלק", sector: "energy", cls: "service", base: 30 },
  // water
  { id: "water-source", he: "מתקן התפלה / מקור מים", sector: "water", cls: "ot", base: 90 },
  { id: "reservoir", he: "מאגר / מגדל / מיכל מים", sector: "water", cls: "ot", base: 80 },
  { id: "pumping-station", he: "תחנת שאיבה", sector: "water", cls: "ot", base: 80 },
  { id: "wastewater", he: "מכון טיהור שפכים", sector: "water", cls: "ot", base: 60 },
  { id: "hydrant", he: "ברז כיבוי (הידרנט)", sector: "water", cls: "service", base: 35 },
  // transport
  { id: "sea-port", he: "נמל ים", sector: "transport", cls: "ot", base: 85 },
  { id: "train-station", he: "תחנת רכבת", sector: "transport", cls: "service", base: 55 },
  { id: "bus-terminal", he: "תחנה מרכזית", sector: "transport", cls: "service", base: 55 },
  { id: "airport", he: "שדה תעופה / מסלול", sector: "transport", cls: "ot", base: 85 },
  { id: "main-road", he: "כביש ראשי / ציר מרכזי", sector: "transport", cls: "service", base: 60 },
  { id: "interchange", he: "מחלף", sector: "transport", cls: "service", base: 60 },
  { id: "bridge", he: "גשר / מנהרה", sector: "transport", cls: "service", base: 65 },
  { id: "traffic-light", he: "צומת מרומזר", sector: "transport", cls: "ot", base: 45 },
  { id: "roundabout", he: "כיכר מרכזית", sector: "transport", cls: "service", base: 30 },
  // communications
  { id: "cell-site", he: "מגדל / אתר סלולרי", sector: "comms", cls: "comms", base: 60 },
  { id: "datacenter", he: "מרכזיה / חוות שרתים", sector: "comms", cls: "it", base: 85 },
  { id: "fiber-backbone", he: "עמוד שדרה סיבי / כבלים", sector: "comms", cls: "comms", base: 75 },
  { id: "camera", he: "מצלמת אבטחה / תנועה", sector: "comms", cls: "iot", base: 25 },
  // health
  { id: "hospital", he: "בית חולים", sector: "health", cls: "service", base: 95 },
  { id: "clinic", he: "מרפאה / רפואה דחופה", sector: "health", cls: "service", base: 55 },
  { id: "nursing-home", he: "בית אבות", sector: "health", cls: "service", base: 60 },
  // emergency
  { id: "mda", he: "תחנת מד\"א / אמבולנסים", sector: "emergency", cls: "service", base: 85 },
  { id: "police", he: "תחנת משטרה", sector: "emergency", cls: "service", base: 75 },
  { id: "fire-station", he: "תחנת כבאות והצלה", sector: "emergency", cls: "service", base: 85 },
  { id: "shelter", he: "מקלט ציבורי", sector: "emergency", cls: "service", base: 55 },
  { id: "siren", he: "צופר התרעה", sector: "emergency", cls: "ot", base: 65 },
  { id: "defibrillator", he: "דפיברילטור ציבורי", sector: "emergency", cls: "service", base: 20 },
  // government
  { id: "municipality", he: "עירייה / מוקד עירוני", sector: "government", cls: "it", base: 80 },
  { id: "court", he: "בית משפט / מוסד ממשלתי", sector: "government", cls: "it", base: 40 },
  // security, industry
  { id: "military-base", he: "בסיס צבאי", sector: "security", cls: "ot", base: 80 },
  { id: "industrial-zone", he: "אזור תעשייה / מפעל גדול", sector: "industry", cls: "ot", base: 55 },
  // education
  { id: "academic", he: "מוסד אקדמי", sector: "education", cls: "service", base: 45 },
  { id: "school", he: "בית ספר / גן ילדים", sector: "education", cls: "service", base: 45 },
  // residential, leisure, urban
  { id: "residential", he: "בתים פרטיים ובנייה", sector: "residential", cls: "service", base: 40 },
  { id: "community-center", he: "מרכז קהילתי / מועדון", sector: "leisure", cls: "service", base: 25 },
  { id: "attraction", he: "אטרקציה / אתר התקהלות", sector: "leisure", cls: "service", base: 30 },
  { id: "street-lighting", he: "תאורת רחוב", sector: "urban", cls: "ot", base: 25 },
];

export const TYPE = Object.fromEntries(TYPES.map((type) => [type.id, type]));

// Link kinds and how impact travels along them (from the TWINSHIELD demo).
export const LINK_KINDS = {
  supply: { he: "אספקה", effect: "הנכס מושבת" },
  network: { he: "רשת", effect: "אובדן שליטה" },
  access: { he: "גישה", effect: "עיכוב" },
  operational: { he: "תפעולי", effect: "תפקוד חלקי" },
  protection: { he: "הגנה", effect: "סיכון מוגבר" },
};

// Who feeds whom, by type. "A feeds B" means B depends on A.
// Every target list is a set of type ids from TYPES.
const ALL_FACILITIES = [
  "hospital", "clinic", "nursing-home", "mda", "police", "fire-station", "shelter", "siren",
  "municipality", "court", "military-base", "industrial-zone", "academic", "school",
  "residential", "community-center", "attraction", "train-station", "bus-terminal", "sea-port", "airport",
];

export const FEEDS = {
  "power-plant": ["substation"],
  substation: [
    ...ALL_FACILITIES, "traffic-light", "street-lighting", "camera", "cell-site", "datacenter",
    "pumping-station", "reservoir", "water-source", "wastewater", "gas-station",
  ],
  "gas-line": ["power-plant", "industrial-zone", "residential", "hospital"],
  "fuel-terminal": ["gas-station", "airport", "military-base"],
  "water-source": ["reservoir", "industrial-zone", "hospital", "residential"],
  "pumping-station": ["reservoir"],
  reservoir: [
    "hospital", "clinic", "nursing-home", "fire-station", "hydrant", "industrial-zone", "school",
    "academic", "residential", "military-base", "attraction", "municipality",
  ],
  // A hydrant is the firefighting water the fire service uses at a site.
  hydrant: ["hospital", "clinic", "nursing-home", "school", "academic", "residential", "industrial-zone", "gas-station"],
  wastewater: ["hospital", "residential", "industrial-zone", "school", "academic"],
  "cell-site": ["police", "fire-station", "mda", "siren", "municipality", "hospital", "camera", "shelter"],
  datacenter: [
    "municipality", "traffic-light", "camera", "siren", "street-lighting", "pumping-station",
    "hospital", "police", "fire-station", "mda", "shelter", "substation",
  ],
  "fiber-backbone": ["datacenter", "cell-site"],
  "main-road": ["hospital", "fire-station", "mda", "police", "school", "academic", "residential", "bus-terminal"],
  interchange: ["main-road", "traffic-light", "bus-terminal", "train-station"],
  bridge: ["main-road"],
  "traffic-light": ["main-road", "hospital", "fire-station", "mda"],
  "street-lighting": ["main-road"],
  "train-station": ["bus-terminal", "academic", "school", "residential"],
  "bus-terminal": ["train-station", "academic", "school", "residential"],
  camera: ["traffic-light", "municipality", "police"],
  hospital: ["mda", "residential"],
  mda: ["residential", "school", "academic", "nursing-home", "shelter", "attraction"],
  police: ["residential", "school", "academic", "court", "hospital", "attraction"],
  "fire-station": [
    "residential", "industrial-zone", "hospital", "nursing-home", "school", "academic",
    "attraction", "gas-station", "substation",
  ],
  shelter: ["residential", "school", "academic", "nursing-home"],
  siren: ["residential", "school", "academic", "hospital", "nursing-home", "industrial-zone", "attraction"],
  municipality: ["fire-station", "police", "mda", "siren", "shelter", "traffic-light", "street-lighting", "main-road"],
};

// The default link kind of everything a source type feeds.
const SOURCE_KIND = {
  "power-plant": "supply",
  substation: "supply",
  "gas-line": "supply",
  "fuel-terminal": "supply",
  "water-source": "supply",
  "pumping-station": "supply",
  reservoir: "supply",
  wastewater: "supply",
  hydrant: "protection",
  "cell-site": "network",
  datacenter: "network",
  "fiber-backbone": "network",
  "main-road": "access",
  interchange: "access",
  bridge: "access",
  "traffic-light": "access",
  "street-lighting": "access",
  "train-station": "access",
  "bus-terminal": "access",
  camera: "operational",
  hospital: "operational",
  municipality: "operational",
  mda: "protection",
  police: "protection",
  "fire-station": "protection",
  shelter: "protection",
  siren: "protection",
};

export function linkKind(fromType, toType) {
  if (fromType === "hospital" && toType === "mda") return "operational";
  return SOURCE_KIND[fromType] ?? "operational";
}

// The types a working city is expected to have. Coverage is measured against
// this list: a type here with no entity is a gap, not an absence.
export const EXPECTED = [
  "substation", "reservoir", "pumping-station", "wastewater", "hydrant",
  "main-road", "traffic-light", "street-lighting", "bus-terminal", "train-station",
  "cell-site", "datacenter", "camera",
  "hospital", "clinic", "nursing-home",
  "mda", "police", "fire-station", "shelter", "siren",
  "municipality", "school", "academic", "residential", "community-center", "gas-station",
];

// Who holds the data for a type no public source lists.
export const DATA_OWNER = {
  "power-plant": "חברת החשמל",
  substation: "חברת החשמל / נגה",
  reservoir: "תאגיד המים",
  "pumping-station": "תאגיד המים",
  wastewater: "תאגיד המים",
  "water-source": "מקורות",
  "main-road": "אגף תנועה והנדסה בעירייה",
  interchange: "נתיבי ישראל",
  bridge: "אגף הנדסה בעירייה",
  "bus-terminal": "משרד התחבורה",
  "train-station": "רכבת ישראל",
  datacenter: "אגף מערכות מידע בעירייה",
  "fiber-backbone": "ספקי תקשורת / מערכות מידע",
  hospital: "משרד הבריאות",
  "nursing-home": "משרד הרווחה",
  mda: "מד\"א",
  police: "משטרת ישראל",
  municipality: "מוקד עירוני / רשות החירום העירונית",
  "military-base": "פיקוד העורף",
  "industrial-zone": "אגף תכנון בעירייה",
};

// Who to notify when an entity of a type is hit. Used by the operational view.
export const RESPONDERS = {
  substation: "חברת החשמל",
  "power-plant": "חברת החשמל",
  reservoir: "תאגיד המים",
  "pumping-station": "תאגיד המים",
  wastewater: "תאגיד המים",
  hydrant: "תאגיד המים · כבאות והצלה",
  "traffic-light": "אגף תנועה בעירייה · משטרת תנועה",
  "main-road": "אגף תנועה בעירייה · משטרת תנועה",
  "street-lighting": "מוקד עירוני 106",
  camera: "מוקד עירוני 106",
  "cell-site": "ספקי הסלולר",
  datacenter: "אגף מערכות מידע בעירייה",
  hospital: "הנהלת בית החולים · משרד הבריאות",
  clinic: "קופות החולים",
  "nursing-home": "משרד הרווחה · אגף רווחה בעירייה",
  mda: "מד\"א",
  police: "משטרת ישראל",
  "fire-station": "כבאות והצלה",
  shelter: "רשות החירום העירונית",
  siren: "פיקוד העורף",
  municipality: "רשות החירום העירונית",
  school: "אגף חינוך בעירייה",
  academic: "הנהלת המוסד",
  residential: "מוקד עירוני 106 · תושבים",
  "community-center": "אגף קהילה בעירייה",
  "gas-station": "כבאות והצלה",
};

export function feedsOf(typeId) {
  return FEEDS[typeId] ?? [];
}

export function dependsOnTypes(typeId) {
  return Object.keys(FEEDS).filter((from) => FEEDS[from].includes(typeId));
}
