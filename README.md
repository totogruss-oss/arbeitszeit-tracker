# Arbeitszeit

Persönliche Arbeitszeiterfassung für eine Lehrkraft (IGS, Niedersachsen). Eine Web-App (PWA) für Smartphone, iPad und Mac. Die Daten liegen in Supabase (Rechenzentrum Frankfurt).

## Was die App kann (MVP)

- **Timer mit einem Tipp:** Tätigkeit antippen startet die Erfassung. Eine andere antippen wechselt. Stopp beendet. Weniger als 1 Minute wird verworfen.
- **Nachtrag:** frei wählbare Blöcke, auch über Mitternacht. Merkmal „mit KI“. Notiz ohne Schülernamen.
- **WebUntis-Abgleich:** Der persönliche iCal-Link wird über die Edge Function `untis-sync` gelesen, inklusive Vertretungen.
  - Fehlt eine Stunde im Feed, wird sie als *Ausfall* markiert und zählt nicht.
  - Bearbeitete Stunden werden nicht mehr überschrieben.
  - Ältere Wochen bleiben eingefroren.
- **Gezählt wird bis jetzt:** in allen Ansichten. Spätere WebUntis-Stunden gelten als „geplant“. Das Deputat rechnet weiterhin mit der ganzen Woche.
- **Jede Minute zählt einmal:** Überlappende Einträge werden zerlegt. Unterricht aus WebUntis hat Vorrang, sonst der später begonnene Eintrag.
- **Soll:**
  - *Jahresmodell:* Jahresarbeitszeit verteilt auf die Schultage; Ferien haben Soll 0.
  - *Wochenmodell:* jede Woche gleich.
  - Feiertage Niedersachsen werden automatisch berechnet. Die Ferien sind in den Einstellungen pflegbar.
- **Ansichten:**
  - **Heute:** Tagesstand in einem Satz, Tagesband, Timer, vier passende Tätigkeiten, Einträge.
  - **Woche:** Kalenderraster, Ist/Soll, Tätigkeiten
  - **Trends:** Wochensäulen gegen Soll, Heatmap Wochentag × Uhrzeit, Anteile für Abend, Wochenende, Ferien und KI
- **Deputat (Untis-Logik):** Wochenbilanz der Unterrichtsverpflichtung in 45-Minuten-Einheiten. Faktor = Minuten ÷ 45, also 40 Min. = 0,889 und 30 Min. = 0,667. Dazu kommen die Anrechnungsstunden, abgezogen wird die Regelstundenzahl (§ 3 Nds. ArbZVO-Schule).
- **Rechenregeln & Dokumentation:** eigene Seite in der App (Einstellungen → ⓘ). Sie erklärt beide Konten, die Faktoren und die Untis-Vertretungsabrechnung und enthält eine Prüf-Checkliste. Persönliche Abrechnungen liegen nur in der Datenbank.
- **Tätigkeitsgruppen:** vier Gruppen mit je einer Farbe. Die Zuordnung ergibt sich aus dem Namen und ist in den Einstellungen änderbar (`settings.params.gruppen`).
- **Vorschläge:** aus den selbst erfassten Einträgen der letzten acht Wochen, nach Wochentag und Uhrzeit.
- **CSV-Export** aller Einträge.

## Aufbau

| Datei | Zweck |
|---|---|
| `index.html`, `styles.css`, `app.js` | Oberfläche (ohne Build-Schritt) |
| `calc.js` | reine Rechenlogik: Zeitscheiben, Soll, Feiertage, Ferien, Deputat |
| `docs.js` | Seite „Rechenregeln“ (allgemeine Regeln; persönliche Werte kommen aus der Datenbank) |
| `config.js` | Supabase-URL und *öffentlicher* Schlüssel; die Daten schützt Row Level Security |
| `vendor/` | Supabase-Bibliothek 2.121.0, fest eingebunden (npm-Paket `@supabase/supabase-js`, Datei `dist/umd/supabase.js`) |
| `vendor/hanken-grotesk-*` | Schrift Hanken Grotesk (SIL Open Font License), lokal eingebunden |
| `sw.js`, `manifest.webmanifest`, `icons/` | Installierbare PWA |
| `supabase/functions/untis-sync/` | Edge Function für den WebUntis-Abgleich |
| `test/calc.test.mjs` | Tests: `TZ=Europe/Berlin node test/calc.test.mjs` |

Der WebUntis-Link enthält einen persönlichen Schlüssel. Er steht nur in der Datenbank (Tabelle `settings`, nur für den eigenen Login lesbar) und nie im Repository.

Der Abgleich ruft nur `https`-Adressen von `webuntis.com` ab.

## Konten

Die App bietet keine Registrierung an. Wirksam gesperrt sind neue Konten erst, wenn sie im Supabase-Projekt abgeschaltet sind (Authentication → „Allow new users to sign up“ aus). Der öffentliche Schlüssel allein verhindert das nicht.

## Installieren

- **Android (Chrome):** Menü → *App installieren*
- **iPad (Safari):** Teilen → *Zum Home-Bildschirm*
- **Mac (Safari):** Ablage → *Zum Dock hinzufügen* (Dia/Chrome: Installieren-Symbol)

## Bewusst noch nicht enthalten (Anti-Roadmap bis Mitte Januar 2027)

- Import von Claude-/Gemini-Exporten
- NFC und Freiraum-Experimente
- Mehrere Nutzer
- PDF-Bericht für die Schulleitung
