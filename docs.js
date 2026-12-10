// Dokumentation „Rechenregeln“ – allgemeine Regeln stehen hier (öffentliches Repo, keine persönlichen Daten).
// Persönliche Werte (Anrechnungen, Abrechnungen) kommen zur Laufzeit aus der Datenbank (nur nach Login).

const num = (v, d = 3) => (v === null || v === undefined || v === "" ? "–" : Number(v).toLocaleString("de-DE", { minimumFractionDigits: d, maximumFractionDigits: d }));
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

function abrechnungCard(a) {
  const auf = a.aufsichten ?? {};
  const rows = [
    ["Übertrag aus Vorjahr (WK)", a.uebertrag_vorjahr],
    [`Wertkorrektur Periode${a.wk_wochen ? ` (${num(a.wk_wochen, 1)} Wochen)` : ""}`, a.wk_periode],
    ["Summe „Vertretungen“ (inkl. WK)", a.vertretungen],
    ["Entfälle (gezählt)", a.entfaelle !== undefined ? -a.entfaelle : undefined],
    ["Entfälle nicht gezählt (z. B. Krankheit, Tutorentag)", a.entfall_nicht_gezaehlt],
    ["Saldo (Summe gesamt)", a.summe],
  ].filter(([, v]) => v !== undefined);
  const check = a.vertretungen !== undefined && a.entfaelle !== undefined && a.summe !== undefined
    ? Math.abs(a.vertretungen - a.entfaelle - a.summe) < 0.005 : null;
  return `
    <div class="card">
      <h3>Abrechnung vom ${esc(a.erstellt ?? "?")} · Zeitraum ${esc(a.zeitraum ?? "?")}</h3>
      <table class="simple">${rows.map(([k, v]) => `<tr><td>${esc(k)}</td><td class="num">${num(v)}</td></tr>`).join("")}</table>
      ${auf.geplant !== undefined ? `<p class="small muted">Pausenaufsichten: geplant ${auf.geplant} · Entfall ${auf.entfall} · Vertretung ${auf.vertretung} · gehalten ${auf.gehalten}</p>` : ""}
      ${check !== null ? `<p class="small ${check ? "saldo-pos" : "saldo-neg"}">${check ? "✔ Rechnerisch stimmig: Vertretungen − Entfälle = Saldo." : "✘ Summen gehen nicht auf – nachfragen."}</p>` : ""}
      ${a.wk_periode && a.wk_wochen ? `<p class="small muted">Die Wertkorrektur entspricht ${num(a.wk_periode / a.wk_wochen)} Std. je Woche, die dein Plan über (+) bzw. unter (−) der Verpflichtung liegt.</p>` : ""}
      ${(a.notizen ?? []).length ? `<h3 style="margin-top:.8rem">Auffälligkeiten / zu klären</h3><ul>${a.notizen.map((n) => `<li>${esc(n)}</li>`).join("")}</ul>` : ""}
    </div>`;
}

export function renderDocs(settings) {
  const dep = settings?.params?.deputat ?? {};
  const anr = dep.anrechnungen ?? [];
  const anrSum = anr.reduce((a, x) => a + (+x.std || 0), 0);
  const regel = +dep.regelstunden || 24.5;
  const abr = settings?.params?.abrechnungen ?? [];

  return `
    <div class="week-nav"><button class="btn small" id="docs-back">‹ Zurück</button></div>

    <div class="card doc">
      <h3>1 · Zwei Konten – nicht verwechseln</h3>
      <table class="simple">
        <tr><th></th><th>Deputatskonto (Untis)</th><th>Arbeitszeit (dieser Tracker)</th></tr>
        <tr><td>Was</td><td>Unterrichtsverpflichtung</td><td>gesamte Arbeitszeit</td></tr>
        <tr><td>Einheit</td><td>Unterrichtsstunde = 45 Min.</td><td>Zeitstunde = 60 Min.</td></tr>
        <tr><td>Soll</td><td>${num(regel, 1)} Std./Woche (IGS)</td><td>40 h/Woche bzw. Jahresarbeitszeit</td></tr>
        <tr><td>Wer rechnet</td><td>Schule (Vertretungsabrechnung)</td><td>du selbst</td></tr>
      </table>
      <p class="small muted">Das Deputat sagt nur, wie viel Unterricht du schuldest. Was du dafür und daneben tatsächlich arbeitest, zeigt erst die Zeiterfassung.</p>
    </div>

    <div class="card doc">
      <h3>2 · Umrechnung: Faktor = Minuten ÷ 45</h3>
      <table class="simple">
        <tr><th>Einheit an der AWG</th><th class="num">Minuten</th><th class="num">Faktor</th><th>Beispiele</th></tr>
        <tr><td>Unterrichtsstunde (1 Untis-Stunde)</td><td class="num">40</td><td class="num">0,889</td><td>Fachunterricht, TZ (Trainingszeit), Vertretung</td></tr>
        <tr><td>Doppelstunde (Block)</td><td class="num">80</td><td class="num">1,778</td><td>z. B. GL Mo 1/2</td></tr>
        <tr><td>Halbe Einheit</td><td class="num">30</td><td class="num">0,667</td><td>A&amp;Ü, Verfügung (Vfg), LZ (Lesezeit)</td></tr>
      </table>
      <p class="small muted">In älteren Tabellen stehen die Faktoren gerundet als 0,88 bzw. 0,66. Untis rechnet mit 0,889 bzw. 0,667.<br>
      Beispiel: 4 gehaltene Stunden Englisch pro Woche = 4 × 0,889 = 3,56 Deputatsstunden.</p>
    </div>

    <div class="card doc">
      <h3>3 · Ermäßigungen (Anrechnungsstunden)</h3>
      <table class="simple">
        ${anr.map((a) => `<tr><td>${esc(a.name)}</td><td class="num">${num(a.std, 1)} Std.</td></tr>`).join("")}
        <tr><td><b>Summe Anrechnung</b></td><td class="num"><b>${num(anrSum, 1)} Std.</b></td></tr>
        <tr><td>Verfügbar für Unterricht (${num(regel, 1)} − ${num(anrSum, 1)})</td><td class="num">${num(regel - anrSum, 1)} Std.</td></tr>
      </table>
      <p class="small muted">Jahrgangsleitung an IGS: 3 Anrechnungsstunden (Anlage 1 zu § 12 Abs. 1 Nds. ArbZVO-Schule). Die IT-/KI-Beauftragung wird aus den schulischen Anrechnungsstunden vergeben. Die Höhe ist für das laufende Schuljahr bestätigt. Sitzungen der erweiterten Schulleitung bringen keine Anrechnung. Sie kommen zusätzlich hinzu und erscheinen deshalb nur in der Arbeitszeit, nicht im Deputat. Anpassen unter Einstellungen → Deputat.</p>
    </div>

    <div class="card doc">
      <h3>4 · Wochenbilanz (so rechnet der Tracker)</h3>
      <p><b>Σ (gehaltene Minuten ÷ 45) + Anrechnungsstunden − ${num(regel, 1)} = Plus/Minus</b></p>
      <ul class="small">
        <li>Gezählt werden nur WebUntis-Einträge der Tätigkeiten ${esc((dep.kategorien ?? []).join(", ") || "–")}. Pausenaufsichten, Konferenzen, Sitzungen der erweiterten Schulleitung und Projekttage zählen nicht.</li>
        <li>Als „Ausfall“ markierte Stunden zählen nicht. Der WebUntis-Feed kennt den Grund nicht. Ob ein Ausfall in der Abrechnung gegen dich zählt, siehst du nur dort (Punkt 5).</li>
        <li>Beispiel Stundenverteilung 2024/25: 20 gehaltene Stunden ergeben gewichtet 17,16, plus 5 Anrechnung = 22,16. Das sind −2,34 je Woche.</li>
      </ul>
    </div>

    <div class="card doc">
      <h3>5 · Die Untis-Vertretungsabrechnung lesen</h3>
      <table class="simple">
        <tr><th>Art</th><th>Bedeutung</th><th>Wirkung</th></tr>
        <tr><td>+V</td><td>Vertretung gehalten</td><td>+ Faktor</td></tr>
        <tr><td>−E / −F</td><td>Entfall bzw. Freisetzung, <b>gezählt</b></td><td>− Faktor</td></tr>
        <tr><td>E / F (Wert 0)</td><td>Entfall, <b>nicht gezählt</b> (z. B. Krankheit, Tutorentag, Kompetenzanalyse)</td><td>0</td></tr>
        <tr><td>Statt-Vertretung</td><td>eigene Stunde fällt aus (−), du vertrittst zeitgleich (+)</td><td>netto 0</td></tr>
        <tr><td>P / PE</td><td>Pausenaufsicht (Vertretung / Entfall)</td><td>separat gezählt</td></tr>
        <tr><td>WK</td><td>Wertkorrektur: Übertrag aus dem Vorjahr oder Abweichung deines Plans vom Soll je Periode</td><td>±</td></tr>
      </table>
      <p class="small muted">„Zähler“ = laufender Saldo. Am Ende gilt: <b>Vertretungen (inkl. WK) − Entfälle = Summe gesamt</b>.</p>
    </div>

    ${abr.length ? abr.map(abrechnungCard).join("") : '<div class="card doc"><h3>6 · Deine Abrechnungen</h3><p class="muted">Noch keine Abrechnung hinterlegt.</p></div>'}

    <div class="card doc">
      <h3>7 · Prüf-Checkliste für die nächste Abrechnung</h3>
      <ol class="small">
        <li><b>Faktoren:</b> 40 Min. = 0,889 und 30 Min. = 0,667? Abweichende Werte markieren.</li>
        <li><b>Übertrag:</b> Entspricht der Übertrag dem Endsaldo der letzten Abrechnung?</li>
        <li><b>Summenprobe:</b> Vertretungen − Entfälle = Summe gesamt?</li>
        <li><b>Gezählte Entfälle (−E/−F):</b> Lag der Ausfall bei dir (dann gezählt) oder fiel die Lerngruppe weg, obwohl du dienstlich verfügbar oder gebunden warst (Exkursion, Prüfung, Konferenz)? Jeden Fall einzeln prüfen.</li>
        <li><b>Nicht gezählte Entfälle:</b> Krankheit und schulische Sondertage dürfen nicht gegen dich zählen.</li>
        <li><b>Wertkorrektur:</b> Plan-Deputat pro Woche (Tracker, Woche → Deputat) × Wochen − Soll × Wochen ≈ WK?</li>
        <li><b>Pausenaufsichten:</b> Stimmen geplant, Entfall, Vertretung und gehalten mit deinen Daten überein?</li>
        <li><b>Saldo-Verwendung:</b> Wie wird ein Plus ausgeglichen (Freistellung, Verrechnung, Mehrarbeitsvergütung)? Schriftlich bestätigen lassen.</li>
      </ol>
    </div>

    <div class="card doc">
      <h3>8 · Richtwerte: Wie viel ist Unterricht?</h3>
      <p>Eine verbreitete Faustformel lautet: 40-Stunden-Woche, davon 53 % Unterricht und 47 % Vor- und Nachbereitung, Konferenzen usw. Die Messung für Niedersachsen (Göttinger Arbeitszeitstudie 2015/16) kommt zu einem anderen Ergebnis:</p>
      <table class="simple">
        <tr><th>Quelle</th><th>Unterricht</th><th>Unterrichtsnah</th><th>Sonstiges</th></tr>
        <tr><td>Faustformel</td><td>53 %</td><td colspan="2">47 % (zusammen)</td></tr>
        <tr><td>Studie, Gesamtschule Nds.</td><td>33 % (15:29 h)</td><td>31 % (14:37 h)</td><td>36 % (16:36 h)</td></tr>
        <tr><td>Studie, alle Schulformen</td><td>35 %</td><td>31 %</td><td>33 %</td></tr>
      </table>
      <ul class="small">
        <li><b>Bezugsgröße:</b> 40-h-Woche der Beamt:innen in Niedersachsen, auf die Schulwochen umgerechnet = <b>46:38 h je Schulwoche</b> bzw. <b>1.784 h im Jahr</b> (Expertengremium). Diesen Wert nutzt der Tracker als Standard im Jahresmodell.</li>
        <li><b>Gesamtschulen</b> lagen im Mittel genau auf der Norm (+4 Min.), mit großer Streuung zwischen einzelnen Lehrkräften.</li>
        <li><b>Umrechnung:</b> ${num(regel, 1)} Deputatsstunden × 45 Min. = ${num(regel * 0.75, 1)} Zeitstunden. Das sind ${num(regel * 0.75 / 40 * 100, 0)} % von 40 h und ${num(regel * 0.75 / 46.63 * 100, 0)} % von 46,6 h.</li>
        <li><b>Mögliche Herkunft der 53 %:</b> ${num(regel, 1)} „Stunden“ als volle Zeitstunden gerechnet und durch 46,6 h geteilt (≈ 53 %). Eine Deputatsstunde hat aber 45 Minuten. <i>[Annahme, nicht belegt]</i></li>
        <li><b>Unterrichtsnah</b> = Vor- und Nachbereitung, Korrekturen. <b>Sonstiges</b> = Konferenzen, Gespräche, Verwaltung, Funktionsaufgaben.</li>
      </ul>
    </div>

    <div class="card doc">
      <h3>Quellen</h3>
      <ul class="small">
        <li>§ 3 Abs. 1 Satz 2 Nds. ArbZVO-Schule: „Eine Unterrichtsstunde wird mit 45 Minuten berechnet.“ § 3 Abs. 2 Nr. 7: Regelstundenzahl IGS 24,5. Anlage 1 zu § 12 Abs. 1: Jahrgangsleitung 3 Anrechnungsstunden. <a href="https://www.schure.de/20411/ndsarbzvo-schule.htm" target="_blank" rel="noopener">schure.de/20411</a></li>
        <li>Arbeitszeitregelung für Lehrkräfte, Bildungsportal Niedersachsen: <a href="https://bildungsportal-niedersachsen.de/schulorganisation/in-schule-arbeiten/arbeitszeit/lehrkraefte/arbeitszeitregelung-fuer-lehrkraefte" target="_blank" rel="noopener">bildungsportal-niedersachsen.de</a></li>
        <li>Expertengremium Arbeitszeitanalyse Niedersachsen, Abschlussbericht 2018 (Göttinger Arbeitszeitstudie 2015/16): <a href="https://www.mk.niedersachsen.de/download/137224/PowerPoint-Praesentation_zu_den_Empfehlungen_zur_Entwicklung_arbeitszeitrechtlicher_Normen_fuer_Lehrerinnen_und_Lehrer_sowie_Schulleitungen_an_niedersaechsischen_Schulen.pdf" target="_blank" rel="noopener">mk.niedersachsen.de (Präsentation)</a></li>
        <li>Schulinterne Unterlagen (nur bei dir): Stundenverteilung 2018/19 und 2024/25, Einsatzwunsch 2024/25, Untis-Vertretungsabrechnung.</li>
        <li><i>Offen:</i> Erlasslage zur Verrechnung von Entfällen und zum Ausgleich von Plusstunden. Vor einem Gespräch mit der Schulleitung prüfen.</li>
      </ul>
    </div>`;
}
