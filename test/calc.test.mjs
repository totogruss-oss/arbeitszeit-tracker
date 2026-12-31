// Ausführen: TZ=Europe/Berlin node test/calc.test.mjs
import assert from "node:assert/strict";
import * as C from "../calc.js";

const iso = (s) => new Date(s).toISOString();
const E = (id, s, e, extra = {}) => ({ id, start_at: iso(s), end_at: e ? iso(e) : null, category_id: extra.cat ?? "c" + id, source: extra.source ?? "manual", status: extra.status ?? "ok", ai_assisted: !!extra.ai });
const day = new Date(2026, 11, 8), next = C.addDays(day, 1);

// 1) Überlappung zählt einmal: 08:00–10:00 Untis + 09:00–11:00 manuell = 3 h, Untis gewinnt 9–10
let segs = C.slice([E(1, "2026-12-08T08:00", "2026-12-08T10:00", { source: "untis" }), E(2, "2026-12-08T09:00", "2026-12-08T11:00")], day, next);
let s = C.summarize(segs);
assert.equal(s.total, 180);
assert.equal(s.byCat.get("c1"), 120);
assert.equal(s.byCat.get("c2"), 60);

// 2) Ausfall zählt nicht
s = C.summarize(C.slice([E(1, "2026-12-08T08:00", "2026-12-08T10:00", { source: "untis", status: "ausfall" })], day, next));
assert.equal(s.total, 0);

// 3) Eintrag über Mitternacht wird am Tagesrand abgeschnitten
s = C.summarize(C.slice([E(1, "2026-12-08T23:00", "2026-12-09T01:00")], day, next));
assert.equal(s.total, 60);

// 4) Laufender Timer zählt bis "jetzt"
s = C.summarize(C.slice([E(1, "2026-12-08T20:00", null)], day, next, new Date("2026-12-08T20:30")));
assert.equal(s.total, 30);

// 5) Feiertage & Ostern
assert.equal(C.dateKey(C.easterSunday(2027)), "2027-03-28");
assert.equal(C.holidayName("2027-05-06"), "Christi Himmelfahrt");
assert.equal(C.holidayName("2026-10-31"), "Reformationstag");

// 6) Ferien-Parser
const fer = C.parseFerien("23.12.2026 - 09.01.2027  # Weihnachten\n2027-02-01 bis 2027-02-02\n07.05.2027");
assert.deepEqual(fer, [["2026-12-23", "2027-01-09"], ["2027-02-01", "2027-02-02"], ["2027-05-07", "2027-05-07"]]);

// 7) Soll: Wochenmodell 40 h -> Mo 8 h, Sa 0, Feiertag 0
const w = { target_model: "woche", weekly_target_hours: 40, params: {} };
assert.equal(C.dailyTargetMinutes(new Date(2026, 11, 7), w), 480);
assert.equal(C.dailyTargetMinutes(new Date(2026, 11, 12), w), 0);
assert.equal(C.dailyTargetMinutes(new Date(2026, 11, 25), w), 0);

// 8) Soll: Jahresmodell – Ferientag 0, Schultag = Jahresstunden / Schultage, Summe über Schuljahr = Jahresstunden
const j = { target_model: "jahr", params: { annual_hours: 1770, ferien: "23.12.2026 - 09.01.2027" } };
assert.equal(C.dailyTargetMinutes(new Date(2027, 0, 5), j), 0);
const total = C.rangeTargetMinutes(new Date(2026, 7, 1), new Date(2027, 7, 1), j);
assert.ok(Math.abs(total - 1770 * 60) < 0.01, "Jahressumme " + total);

// 9) Heatmap
const hm = C.heatmap(C.slice([E(1, "2026-12-08T08:30", "2026-12-08T09:30")], day, next)); // Dienstag
assert.equal(hm[1][8], 30); assert.equal(hm[1][9], 30);

// 10) KW
assert.equal(C.isoWeek(new Date(2026, 11, 7)), 50);
console.log("Alle Rechentests bestanden ✔");

// 11) Deputat: 40 Min. = 0,889 · 30 Min. = 0,667 · Ausfall & andere Kategorien zählen nicht
{
  const U = (id, s, e, cat, status = "ok") => ({ id, start_at: iso(s), end_at: iso(e), category_id: cat, source: "untis", status });
  const ents = [
    U(1, "2026-12-07T07:55", "2026-12-07T09:15", "unt"),      // 80 Min. = 1,778
    U(2, "2026-12-07T13:05", "2026-12-07T13:35", "vfg"),      // 30 Min. = 0,667
    U(3, "2026-12-08T07:55", "2026-12-08T09:15", "unt", "ausfall"),
    U(4, "2026-12-08T09:15", "2026-12-08T09:35", "aufs"),     // Aufsicht zählt nicht
    { ...U(5, "2026-12-08T10:00", "2026-12-08T10:40", "unt"), source: "manual" },
  ];
  const r = C.deputatUnits(ents, new Date(2026, 11, 7), new Date(2026, 11, 14), new Set(["unt", "vfg"]));
  assert.equal(Math.round(r.units * 1000) / 1000, 2.444);
  assert.equal(Math.round(C.unitFactor(40) * 1000) / 1000, 0.889);
  assert.equal(Math.round(C.unitFactor(30) * 1000) / 1000, 0.667);
  // Beispiel Stundenverteilung 24/25: 17,16 Einheiten (gerundete Faktoren) + 5 Anrechnung − 24,5 = −2,34
  const b = C.deputatBilanz(17.16, C.DEFAULT_DEPUTAT);
  assert.equal(Math.round(b.saldo * 100) / 100, -2.34);
}
console.log("Deputat-Tests bestanden ✔");

// Tätigkeitsgruppen
{
  assert.equal(C.groupOf({ id: "1", name: "Mathe", is_teaching: true }), "b");
  assert.equal(C.groupOf({ id: "1", name: "Vor- und Nachbereitung" }), "y");
  assert.equal(C.groupOf({ id: "1", name: "Konferenzen und Dienstbesprechungen" }), "p");
  assert.equal(C.groupOf({ id: "1", name: "Jahrgangsleitung" }), "w");
  assert.equal(C.groupOf({ id: "1", name: "Jahrgangsleitung" }, { 1: "p" }), "p"); // eigene Auswahl gewinnt
  assert.equal(C.groupOf({ id: "1", name: "Jahrgangsleitung" }, { 1: "x" }), "w"); // ungültige Auswahl
  assert.equal(C.groupOf(undefined), "w");
}
// Vorschläge
{
  const cats = ["a", "b", "c", "d", "e"].map((id) => ({ id }));
  const e = (day, h, category_id, x = {}) => ({ start_at: new Date(2026, 11, day, h).toISOString(), end_at: new Date(2026, 11, day, h + 1).toISOString(), category_id, source: "timer", status: "ok", ...x });
  const now = new Date(2026, 11, 10, 16); // Donnerstag, 16 Uhr
  assert.deepEqual(C.suggest([], cats, now), { ids: ["a", "b", "c", "d"], basis: "start" });
  // Do 16 Uhr (3 Punkte) schlägt zweimal Di/Mi 16 Uhr; morgens Erfasstes kommt danach
  const h = [e(3, 16, "e"), e(1, 16, "d"), e(2, 16, "d"), e(1, 8, "c"), e(2, 8, "c"), e(3, 8, "c"), e(3, 16, "b", { source: "untis" })];
  assert.deepEqual(C.suggest(h, cats, now), { ids: ["e", "d", "c", "a"], basis: "zeit" });
  assert.equal(C.suggest([e(1, 8, "c")], cats, now).basis, "haeufig");
  assert.equal(C.suggest([e(1, 16, "weg")], cats, now).basis, "start"); // ausgeblendete Tätigkeit zählt nicht
}
console.log("Gruppen- und Vorschlags-Tests bestanden ✔");

// Gezählt wird nur bis jetzt: laufende Stunde anteilig, spätere gar nicht, vergangene ganz
{
  const at = (day, h, m = 0) => new Date(2026, 11, day, h, m);
  const lesson = (day, h) => ({ start_at: at(day, h).toISOString(), end_at: at(day, h + 1).toISOString(), category_id: "u", source: "untis", status: "ok" });
  const week = [lesson(2, 8), lesson(3, 10), lesson(4, 8)], from = at(1, 0), to = at(7, 0);
  const total = (now) => C.summarize(C.slice(week, from, C.untilNow(to, now))).total;
  assert.equal(total(at(3, 10, 20)), 80); // Mi ganz + 20 Min. vom Do
  assert.equal(total(at(20, 0)), 180);    // abgeschlossene Woche unverändert
  assert.equal(C.summarize(C.slice(week, from, C.untilNow(to, new Date(2026, 10, 1)))).total, 0); // künftige Woche
}
console.log("Tests „bis jetzt“ bestanden ✔");
