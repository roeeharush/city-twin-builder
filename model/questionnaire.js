// The onboarding questionnaire: ten general questions a municipality answers
// once. The answers do not describe assets (those come from the data); they set
// how the system rates and links them. Every answer maps to explicit parameters
// in `profileFromAnswers`, so each rating can be traced back to an answer.

export const QUESTIONS = [
  {
    id: "size",
    text: "מה גודל האוכלוסייה ברשות?",
    options: [
      { id: "small", text: "עד 50 אלף" },
      { id: "medium", text: "50-150 אלף" },
      { id: "large", text: "מעל 150 אלף" },
    ],
    default: "large",
  },
  {
    id: "threat",
    text: "מה תרחיש האיום המרכזי שהרשות נערכת אליו?",
    options: [
      { id: "cyber", text: "תקיפת סייבר על תשתיות" },
      { id: "war", text: "מלחמה / ירי טילים" },
      { id: "earthquake", text: "רעידת אדמה" },
      { id: "flood", text: "הצפה / מזג אוויר קיצוני" },
      { id: "all", text: "כל התרחישים במשקל שווה" },
    ],
    default: "all",
  },
  {
    id: "shelters-remote",
    text: "האם המקלטים הציבוריים מנוטרים ומנוהלים מרחוק?",
    options: [
      { id: "yes", text: "כן, כולם" },
      { id: "partial", text: "חלקם" },
      { id: "no", text: "לא, פתיחה ובדיקה ידנית" },
      { id: "unknown", text: "לא יודע" },
    ],
    default: "unknown",
  },
  {
    id: "traffic-central",
    text: "האם הרמזורים מנוהלים ממרכז בקרת תנועה?",
    options: [
      { id: "yes", text: "כן, כולם מחוברים" },
      { id: "partial", text: "חלקם" },
      { id: "no", text: "לא, בקרים מקומיים" },
      { id: "unknown", text: "לא יודע" },
    ],
    default: "unknown",
  },
  {
    id: "cameras-connected",
    text: "האם מצלמות העירייה מחוברות למוקד עירוני (106) ברשת אחת?",
    options: [
      { id: "yes", text: "כן" },
      { id: "no", text: "לא" },
      { id: "unknown", text: "לא יודע" },
    ],
    default: "unknown",
  },
  {
    id: "generators",
    text: "כמה מהמתקנים הקריטיים (בריאות, מים, חירום) מגובים בגנרטור?",
    options: [
      { id: "most", text: "רובם, עם בדיקות תקופתיות" },
      { id: "some", text: "חלקם" },
      { id: "few", text: "מעטים או אף אחד" },
      { id: "unknown", text: "לא יודע" },
    ],
    default: "unknown",
  },
  {
    id: "water-operator",
    text: "מי מפעיל את מערך המים והביוב?",
    options: [
      { id: "utility", text: "תאגיד מים עירוני" },
      { id: "municipality", text: "העירייה ישירות" },
      { id: "regional", text: "גוף אזורי / מקורות" },
    ],
    default: "utility",
  },
  {
    id: "command-center",
    text: "האם יש מוקד עירוני / חמ\"ל שפועל 24/7?",
    options: [
      { id: "yes", text: "כן" },
      { id: "emergency-only", text: "רק בשעת חירום" },
      { id: "no", text: "לא" },
    ],
    default: "yes",
  },
  {
    id: "congestion",
    text: "עד כמה עומס בצומת מרכזי מתפשט בעיר בשעות שיא?",
    options: [
      { id: "low", text: "מקומי (עד 300 מ')" },
      { id: "medium", text: "שכונתי (עד 700 מ')" },
      { id: "high", text: "רחב (עד 1.5 ק\"מ)" },
    ],
    default: "medium",
  },
  {
    id: "sectors",
    text: "אילו תחומים חובה לכלול בגרסה הראשונה?",
    multiple: true,
    options: [
      { id: "energy", text: "אנרגיה" },
      { id: "water", text: "מים וביוב" },
      { id: "transport", text: "תחבורה" },
      { id: "comms", text: "תקשורת" },
      { id: "health", text: "בריאות" },
      { id: "emergency", text: "חירום והצלה" },
      { id: "education", text: "חינוך" },
      { id: "government", text: "שלטון ומוסדות" },
      { id: "urban", text: "תשתיות עירוניות" },
      { id: "leisure", text: "קהילה ופנאי" },
    ],
    default: ["energy", "water", "transport", "comms", "health", "emergency", "education", "government", "urban"],
  },
];

export function defaultAnswers() {
  return Object.fromEntries(QUESTIONS.map((q) => [q.id, q.default]));
}

// Threat scenario -> weight multiplier per sector.
const THREAT_WEIGHTS = {
  cyber: { energy: 1.15, water: 1.15, comms: 1.25, transport: 1.1, government: 1.1 },
  war: { emergency: 1.25, health: 1.2, energy: 1.1, education: 1.1 },
  earthquake: { health: 1.2, emergency: 1.15, residential: 1.15, education: 1.15, transport: 1.1 },
  flood: { water: 1.25, transport: 1.15, energy: 1.1 },
  all: {},
};

/**
 * Turns answers into the parameters the enrichment engine uses. Every value
 * carries a `why` so a rating can be explained back to the answer behind it.
 */
export function profileFromAnswers(input = {}) {
  const answers = { ...defaultAnswers(), ...input };
  const unknowns = QUESTIONS.filter((q) => answers[q.id] === "unknown").map((q) => q.id);

  // Distances scale with the size of the city.
  const scale = { small: 0.7, medium: 1, large: 1.3 }[answers.size] ?? 1;

  const networkLinks = [];
  if (answers["traffic-central"] === "yes" || answers["traffic-central"] === "partial") networkLinks.push("traffic-light");
  if (answers["cameras-connected"] === "yes") networkLinks.push("camera");
  if (answers["shelters-remote"] === "yes" || answers["shelters-remote"] === "partial") networkLinks.push("shelter");
  // Sirens are remote-triggered by design.
  networkLinks.push("siren");

  // Facilities without a generator fail at once when power goes; the more
  // that lack one, the heavier the supply links weigh.
  const supplyWeight = { most: 0.8, some: 1, few: 1.25, unknown: 1.1 }[answers.generators];

  return {
    answers,
    unknowns,
    sectors: new Set(answers.sectors),
    sectorWeight: THREAT_WEIGHTS[answers.threat] ?? {},
    supplyWeight,
    networkLinks,
    radius: {
      // How far a congested junction delays the emergency services around it.
      congestion: ({ low: 300, medium: 700, high: 1500 }[answers.congestion] ?? 700) * scale,
      // A shelter protects the buildings within walking distance.
      shelter: 250 * scale,
      // A siren is heard within roughly this range.
      siren: 800,
      // A camera watches a junction when it stands this close to it.
      camera: 60,
      // A hydrant serves a facility when it stands this close to it.
      hydrant: 150,
      // The farthest a "nearest provider" link may reach.
      nearest: 6000 * scale,
      // A cell site covers what stands within this range.
      cell: 1500 * scale,
    },
    commandCenter: answers["command-center"],
    waterOperator: answers["water-operator"],
  };
}
