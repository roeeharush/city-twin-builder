// The first deliverable for the municipality: a short Hebrew report of what the
// automatic build found, what it rates as critical, and what is still missing.

import { QUESTIONS } from "../model/questionnaire.js";
import { LINK_KINDS, TYPE } from "../model/types.js";

const pct = (value) => {
  const percent = value * 100;
  // 99.97% is not 100%: one manual seed is still manual.
  return percent > 99 && percent < 100 ? `${(Math.floor(percent * 10) / 10).toFixed(1)}%` : `${Math.round(percent)}%`;
};
const TIER_HE = { critical: "קריטי", high: "גבוה", medium: "בינוני", low: "נמוך" };

function answerText(question, value) {
  const pick = (id) => question.options.find((o) => o.id === id)?.text ?? id;
  return Array.isArray(value) ? value.map(pick).join(", ") : pick(value);
}

export function renderReport(twin, cityName) {
  const lines = [];
  const { coverage } = twin;
  const byType = {};
  for (const e of twin.entities) byType[e.type] = (byType[e.type] ?? 0) + 1;
  const byKind = {};
  for (const l of twin.links) byKind[l.kind] = (byKind[l.kind] ?? 0) + 1;
  const tiers = {};
  for (const e of twin.entities) tiers[e.tier] = (tiers[e.tier] ?? 0) + 1;

  lines.push(`# תאום דיגיטלי ראשוני · ${cityName}`, "");
  lines.push(`נבנה אוטומטית ב-${twin.builtAt.slice(0, 10)} ממידע ציבורי שנשאב ב-${twin.dataFetchedAt.slice(0, 10)}, ומתשובות שאלון האפיון.`, "");
  lines.push("> הרשות לא ממפה מחדש את נכסיה. המערכת משתמשת במידע שכבר קיים ומפורסם, ומעשירה אותו בקריטיות ובקשרים בין ישויות, כדי לדעת מה יושפע באירוע הבא.", "");

  lines.push("## בשורה אחת", "");
  lines.push(
    `נמצאו אוטומטית **${coverage.entities.toLocaleString("he-IL")} ישויות** ב-${coverage.typesFound} מתוך ${coverage.typesExpected} סוגי הישויות שעיר כזו צפויה להחזיק (${pct(coverage.typeCoverage)} כיסוי סוגים). ` +
      `${pct(coverage.automaticShare)} מהישויות הגיעו ממאגרים ציבוריים בלי עבודה ידנית. ` +
      `המערכת הסיקה **${twin.links.length.toLocaleString("he-IL")} קשרים** ביניהן ודירגה ${tiers.critical ?? 0} ישויות כקריטיות.`,
    ""
  );

  lines.push("## מה נמצא", "", "| סוג ישות | כמות | מקור |", "|---|---|---|");
  const sourceOfType = {};
  for (const row of twin.sources) if (row.ok) (sourceOfType[row.type] ??= new Set()).add(row.publisher ?? row.dataset);
  for (const [type, count] of Object.entries(byType).sort((a, b) => b[1] - a[1])) {
    const sources = [...(sourceOfType[type] ?? new Set(["הזנה ידנית"]))].join(", ");
    lines.push(`| ${TYPE[type]?.he ?? type} | ${count} | ${sources} |`);
  }
  lines.push("", "שכבות צפופות (עמודי תאורה, ברזי כיבוי, מבני מגורים) מקובצות לתאי רשת כדי שהמפה והגרף יישארו קריאים.", "");

  lines.push("## הקשרים שהמערכת הוסיפה", "", "| סוג קשר | כמות | משמעות כשהספק נופל |", "|---|---|---|");
  for (const [kind, count] of Object.entries(byKind).sort((a, b) => b[1] - a[1])) {
    lines.push(`| ${LINK_KINDS[kind].he} | ${count.toLocaleString("he-IL")} | ${LINK_KINDS[kind].effect} |`);
  }
  lines.push("", "כל קשר נגזר ממודל התלויות הכללי (מי משפיע על מי לפי סוג) ומכלל מרחבי: הספק הקרוב מסוגו, או טווח השפעה (למשל עומס בצומת מרומזר משפיע על שירותי חירום ברדיוס שנקבע בשאלון).", "");

  lines.push("## הישויות הקריטיות ביותר", "", "| # | ישות | סוג | ציון | למה |", "|---|---|---|---|---|");
  const top = [...twin.entities].sort((a, b) => b.criticality - a.criticality).slice(0, 15);
  top.forEach((e, i) => {
    const why = e.factors.slice(1).sort((a, b) => b.delta - a.delta).slice(0, 2).map((f) => f.label).join("; ");
    lines.push(`| ${i + 1} | ${e.name} | ${TYPE[e.type].he} | ${e.criticality} (${TIER_HE[e.tier]}) | ${why || "משקל הסוג"} |`);
  });
  lines.push("");

  lines.push("## פערים לסגירה עם נציג הרשות", "", "| עדיפות | פער | פרטים | אצל מי המידע |", "|---|---|---|---|");
  for (const gap of twin.gaps.slice(0, 25)) {
    lines.push(`| ${gap.priority} | ${gap.title} | ${gap.detail} | ${gap.ask} |`);
  }
  if (twin.gaps.length > 25) lines.push("", `ועוד ${twin.gaps.length - 25} פערים בעדיפות נמוכה יותר (ראו twin.json).`);
  lines.push("");

  lines.push("## תשובות השאלון ששימשו לבנייה", "", "| שאלה | תשובה |", "|---|---|");
  for (const q of QUESTIONS) lines.push(`| ${q.text} | ${answerText(q, twin.answers[q.id])} |`);
  lines.push("");

  lines.push("## הצעד הבא", "");
  lines.push("1. פגישה עם נציג הרשות: מעבר על טבלת הפערים מלמעלה למטה, והוספת השכבות החסרות (חשמל, מים, מוקד עירוני, מד\"א ומשטרה) מתוך המידע שכבר קיים אצל הרשות ואצל הגופים המפעילים.");
  lines.push("2. אימות הישויות שהוזנו ידנית והקשרים שהוסקו סביב הנכסים הקריטיים ביותר.");
  lines.push("3. השלמת שאלות שנענו ב\"לא יודע\", שכרגע מקבלות ברירת מחדל זהירה.");
  lines.push("");
  lines.push("_הציונים והקשרים הם הערכה ראשונית שנגזרת ממודל כללי וממידע ציבורי, ונועדו לאימות מול הרשות. הם אינם תחליף לסקר תשתיות._");

  return lines.join("\n");
}
