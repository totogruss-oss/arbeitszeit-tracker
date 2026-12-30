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

// Weiße Schrift bleibt auf jeder Tätigkeitsfarbe lesbar (mind. 4,5:1)
{
  for (const hex of ["#2563eb", "#0284c7", "#0891b2", "#d97706", "#059669", "#65a30d", "#ea580c", "#ffff00", "#ffffff"]) {
    assert.ok(C.contrastToWhite(C.readableOnWhiteText(hex)) >= 4.5, hex);
  }
  assert.equal(C.readableOnWhiteText("#475569"), "#475569"); // schon dunkel genug: unverändert
  assert.equal(C.readableOnWhiteText(undefined), "#64748b");
}
console.log("Farb-Tests bestanden ✔");
