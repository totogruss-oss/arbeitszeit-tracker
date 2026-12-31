// Reine Rechenlogik (ohne DOM, ohne Supabase) – testbar mit `node test/calc.test.mjs`.

export const MIN = 60000;
export const DAY_MS = 86400000;

export const pad = (n) => String(n).padStart(2, "0");
export const dateKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const fromKey = (k) => { const [y, m, d] = k.split("-").map(Number); return new Date(y, m - 1, d); };
export const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
export const startOfDay = (d) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };
export const startOfWeek = (d) => { const x = startOfDay(d); const wd = (x.getDay() + 6) % 7; return addDays(x, -wd); }; // Montag

export function isoWeek(d) {
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const day = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - day);
  const y0 = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
  return Math.ceil(((t - y0) / DAY_MS + 1) / 7);
}

export function fmtDur(minutes, withSign = false) {
  const sign = minutes < 0 ? "−" : withSign && minutes > 0 ? "+" : "";
  const m = Math.round(Math.abs(minutes));
  return `${sign}${Math.floor(m / 60)}:${pad(m % 60)}`;
}
export const fmtHours = (minutes) => (minutes / 60).toLocaleString("de-DE", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

// ---------- Feiertage Niedersachsen ----------
export function easterSunday(y) {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4;
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(y, month - 1, day);
}
const holidayCache = new Map();
export function holidaysNds(y) {
  if (holidayCache.has(y)) return holidayCache.get(y);
  const e = easterSunday(y);
  const map = new Map([
    [`${y}-01-01`, "Neujahr"],
    [dateKey(addDays(e, -2)), "Karfreitag"],
    [dateKey(addDays(e, 1)), "Ostermontag"],
    [`${y}-05-01`, "Tag der Arbeit"],
    [dateKey(addDays(e, 39)), "Christi Himmelfahrt"],
    [dateKey(addDays(e, 50)), "Pfingstmontag"],
    [`${y}-10-03`, "Tag der Deutschen Einheit"],
    [`${y}-10-31`, "Reformationstag"],
    [`${y}-12-25`, "1. Weihnachtstag"],
    [`${y}-12-26`, "2. Weihnachtstag"],
  ]);
  holidayCache.set(y, map);
  return map;
}
export const holidayName = (key) => holidaysNds(+key.slice(0, 4)).get(key) ?? null;

// ---------- Ferien ----------
// Eingabe: je Zeile "2026-12-23 bis 2027-01-09", "23.12.2026 - 09.01.2027" oder ein Einzeltag. Text nach "#" = Kommentar.
function normDate(s) {
  s = s.trim();
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (m) return `${m[1]}-${pad(+m[2])}-${pad(+m[3])}`;
  m = s.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})$/);
  if (m) return `${m[3]}-${pad(+m[2])}-${pad(+m[1])}`;
  return null;
}
export function parseFerien(text) {
  const out = [];
  for (const raw of (text ?? "").split(/\n/)) {
    const line = raw.replace(/#.*/, "").trim();
    if (!line) continue;
    const parts = line.split(/\s*(?:bis|–|—|\s-\s)\s*/);
    const a = normDate(parts[0]);
    const b = parts[1] ? normDate(parts[1]) : a;
    if (a && b) out.push([a, b <= a ? a : b]);
  }
  return out;
}
export const isFerien = (key, ranges) => ranges.some(([a, b]) => key >= a && key <= b);

// ---------- Soll ----------
export const schoolYearStart = (d) => new Date(d.getMonth() >= 7 ? d.getFullYear() : d.getFullYear() - 1, 7, 1); // 1. August

const isWeekday = (d) => d.getDay() >= 1 && d.getDay() <= 5;

export function schoolDaysInYear(syStart, ferien) {
  let n = 0;
  for (let d = new Date(syStart); d < new Date(syStart.getFullYear() + 1, 7, 1); d = addDays(d, 1)) {
    const k = dateKey(d);
    if (isWeekday(d) && !holidayName(k) && !isFerien(k, ferien)) n++;
  }
  return n;
}

/**
 * Soll-Minuten eines Tages.
 * settings: { target_model: 'woche' | 'jahr', weekly_target_hours, params: { annual_hours, ferien } }
 *  - 'woche': jede Woche gleich (auch in den Ferien), Mo–Fr je weekly/5, gesetzliche Feiertage 0.
 *  - 'jahr' : Jahresarbeitszeit verteilt auf die Schultage des Schuljahres (Mo–Fr ohne Ferien/Feiertage); Ferien = 0.
 */
const sdCache = new Map();
export function dailyTargetMinutes(d, settings) {
  const k = dateKey(d);
  if (!isWeekday(d) || holidayName(k)) return 0;
  if ((settings?.target_model ?? "jahr") === "woche") return ((settings?.weekly_target_hours ?? 40) * 60) / 5;
  const ferien = parseFerien(settings?.params?.ferien ?? "");
  if (isFerien(k, ferien)) return 0;
  const sy = schoolYearStart(d);
  const ck = `${sy.getFullYear()}|${settings?.params?.ferien ?? ""}`;
  if (!sdCache.has(ck)) sdCache.set(ck, schoolDaysInYear(sy, ferien));
  const days = sdCache.get(ck) || 1;
  return ((settings?.params?.annual_hours ?? 1784) * 60) / days;
}
export function rangeTargetMinutes(from, to, settings) {
  let m = 0;
  for (let d = startOfDay(from); d < to; d = addDays(d, 1)) m += dailyTargetMinutes(d, settings);
  return m;
}

// ---------- Zeitscheiben: jede Minute zählt genau einmal ----------
// Vorrang bei Überlappung: WebUntis-Unterricht vor allem anderen, sonst der später begonnene Eintrag.
function rank(e) { return (e.source === "untis" ? 1e15 : 0) + new Date(e.start_at).getTime(); }

/**
 * entries: [{ id, start_at, end_at|null, category_id, source, status, ai_assisted }]
 * Liefert Segmente [{ start, end, entry }] innerhalb [from, to), ohne Überlappung.
 */
export function slice(entries, from, to, now = new Date()) {
  const f = from.getTime(), t = to.getTime();
  const items = entries
    .filter((e) => e.status !== "ausfall")
    .map((e) => ({ e, s: Math.max(new Date(e.start_at).getTime(), f), en: Math.min(e.end_at ? new Date(e.end_at).getTime() : now.getTime(), t) }))
    .filter((x) => x.en > x.s);
  const cuts = [...new Set(items.flatMap((x) => [x.s, x.en]))].sort((a, b) => a - b);
  const segs = [];
  for (let i = 0; i < cuts.length - 1; i++) {
    const a = cuts[i], b = cuts[i + 1];
    let best = null;
    for (const x of items) if (x.s <= a && x.en >= b && (!best || rank(x.e) > rank(best))) best = x.e;
    if (!best) continue;
    const last = segs[segs.length - 1];
    if (last && last.entry === best && last.end === a) last.end = b;
    else segs.push({ start: a, end: b, entry: best });
  }
  return segs;
}

// Ende der Zählung: höchstens bis jetzt. Spätere WebUntis-Stunden sind geplant, aber noch nicht geleistet.
export const untilNow = (to, now = new Date()) => (to < now ? to : now);

export function summarize(segs) {
  const byCat = new Map();
  let total = 0, ai = 0;
  for (const s of segs) {
    const m = (s.end - s.start) / MIN;
    total += m;
    if (s.entry.ai_assisted) ai += m;
    const c = s.entry.category_id ?? "none";
    byCat.set(c, (byCat.get(c) ?? 0) + m);
  }
  return { total, ai, byCat };
}

// Minuten je Wochentag (0 = Mo) × Stunde (0–23), summiert
export function heatmap(segs) {
  const grid = Array.from({ length: 7 }, () => new Array(24).fill(0));
  for (const s of segs) {
    let a = s.start;
    while (a < s.end) {
      const d = new Date(a);
      const hourEnd = new Date(d); hourEnd.setMinutes(60, 0, 0);
      const b = Math.min(hourEnd.getTime(), s.end);
      grid[(d.getDay() + 6) % 7][d.getHours()] += (b - a) / MIN;
      a = b;
    }
  }
  return grid;
}

// ---------- Deputat (Unterrichtsverpflichtung, Untis-Logik) ----------
// § 3 Abs. 1 Satz 2 Nds. ArbZVO-Schule: Eine Unterrichtsstunde wird mit 45 Minuten berechnet.
// Faktor = tatsächliche Minuten ÷ 45  →  40 Min. = 0,889 · 30 Min. = 0,667 · 80 Min. = 1,778
export const DEFAULT_DEPUTAT = {
  regelstunden: 24.5,
  einheit_min: 45,
  anrechnungen: [{ name: "Jahrgangsleitung", std: 3 }, { name: "IT-/KI-Beauftragung", std: 2 }],
  kategorien: ["Unterricht", "Verfügung (Vertretungsbereitschaft)"],
};
export const unitFactor = (minutes, einheit = 45) => minutes / einheit;
export const anrechnungSumme = (dep) => (dep?.anrechnungen ?? []).reduce((a, x) => a + (+x.std || 0), 0);

/**
 * Deputatsstunden (45-Min.-Einheiten) aus WebUntis-Einträgen im Zeitraum.
 * Zählt nur source = 'untis', status = 'ok', Kategorie in catIds. Ausfälle zählen nicht.
 */
export function deputatUnits(entries, from, to, catIds, einheit = 45) {
  let units = 0, minutes = 0, count = 0;
  for (const e of entries) {
    if (e.source !== "untis" || e.status === "ausfall" || !catIds.has(e.category_id) || !e.end_at) continue;
    const s = new Date(e.start_at), en = new Date(e.end_at);
    if (s < from || s >= to) continue;
    const m = (en - s) / MIN;
    minutes += m; units += m / einheit; count++;
  }
  return { units, minutes, count };
}

/** Wochenbilanz: gehaltene Einheiten + Anrechnung − Regelstundenzahl (anteilig bei Feiertagen nicht korrigiert). */
export function deputatBilanz(units, dep) {
  const anr = anrechnungSumme(dep);
  const regel = +dep?.regelstunden || 24.5;
  return { units, anr, regel, ist: units + anr, saldo: units + anr - regel };
}

// ---------- Tätigkeitsgruppen (vier Farben statt vieler Einzelfarben) ----------
export const GROUPS = { b: "Unterricht", y: "Vorbereiten und korrigieren", p: "Gespräche und Konferenzen", w: "Leitung und Organisation" };
const GROUP_RULES = [
  ["b", /unterricht|verfügung|vertretung|aufsicht/i],
  ["y", /vorbereitung|nachbereitung|korrektur|bewertung|fortbildung/i],
  ["p", /konferenz|besprechung|gespräch|sitzung/i],
];
/** Gruppe einer Tätigkeit: eigene Auswahl (Einstellungen) vor Vorgabe aus dem Namen. */
export function groupOf(cat, chosen = {}) {
  if (!cat) return "w";
  if (GROUPS[chosen?.[cat.id]]) return chosen[cat.id];
  if (cat.is_teaching) return "b";
  return GROUP_RULES.find(([, re]) => re.test(cat.name))?.[0] ?? "w";
}

// ---------- Vorschläge ----------
/**
 * Passende Tätigkeiten für einen Zeitpunkt, aus selbst erfassten Einträgen (WebUntis zählt nicht, das läuft automatisch).
 * Einträge zur gleichen Uhrzeit (± 90 Min.) zählen, am gleichen Wochentag dreifach. Danach die häufigsten, dann die Reihenfolge der Liste.
 * Rückgabe: { ids, basis: "zeit" | "haeufig" | "start" }
 */
export function suggest(history, cats, now, n = 4) {
  const minOfDay = (d) => d.getHours() * 60 + d.getMinutes();
  const t = minOfDay(now), near = new Map(), all = new Map();
  const add = (m, k, v) => m.set(k, (m.get(k) ?? 0) + v);
  for (const e of history) {
    if (e.source === "untis" || e.status === "ausfall" || !e.end_at) continue;
    const s = new Date(e.start_at), a = minOfDay(s), b = a + (new Date(e.end_at) - s) / MIN;
    add(all, e.category_id, 1);
    if (a <= t + 90 && b >= t - 90) add(near, e.category_id, s.getDay() === now.getDay() ? 3 : 1);
  }
  const score = (m, c) => m.get(c.id) ?? 0;
  const ids = cats.map((c, i) => ({ c, i }))
    .sort((x, y) => score(near, y.c) - score(near, x.c) || score(all, y.c) - score(all, x.c) || x.i - y.i)
    .slice(0, n).map((x) => x.c.id);
  const known = (m) => cats.some((c) => m.has(c.id));
  return { ids, basis: known(near) ? "zeit" : known(all) ? "haeufig" : "start" };
}

// ---------- WebUntis-Link ----------
// Gleiche Regel wie in supabase/functions/untis-sync/index.ts
// Nur https-Adressen von webuntis.com (samt Unterdomains), ohne Zugangsdaten und ohne eigenen Port
export function isUntisUrl(value) {
  try {
    const u = new URL(value);
    return u.protocol === "https:" && !u.username && !u.password && !u.port
      && (u.hostname === "webuntis.com" || u.hostname.endsWith(".webuntis.com"));
  } catch { return false; }
}
