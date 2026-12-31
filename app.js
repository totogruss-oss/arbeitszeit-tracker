import { SUPABASE_URL, SUPABASE_KEY } from "./config.js";
import * as C from "./calc.js";
import { renderDocs } from "./docs.js";

// Bibliothek liegt mit fester Version in vendor/ und wird in index.html vor app.js geladen
const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: true, autoRefreshToken: true } });

const DEFAULT_CATS = [
  ["Unterricht", "#2563eb", true],
  ["Verfügung (Vertretungsbereitschaft)", "#0284c7"],
  ["Vor- und Nachbereitung", "#0891b2"],
  ["Korrektur und Bewertung", "#7c3aed"],
  ["Konferenzen und Dienstbesprechungen", "#d97706"],
  ["Gespräche (Eltern/Schüler:innen)", "#db2777"],
  ["Jahrgangsleitung", "#dc2626"],
  ["IT-/KI-Beauftragung", "#059669"],
  ["Aufsichten", "#64748b"],
  ["Fortbildung", "#65a30d"],
  ["Fahrten und Projekte", "#ea580c"],
  ["Verwaltung und Mails", "#475569"],
];
const DEFAULT_FERIEN = `# Niedersachsen, Schuljahr 2026/27 (bitte prüfen)
12.10.2026 - 24.10.2026  # Herbst
23.12.2026 - 09.01.2027  # Weihnachten
01.02.2027 - 02.02.2027  # Winter
22.03.2027 - 03.04.2027  # Ostern
07.05.2027               # Brückentag Himmelfahrt
18.05.2027               # Pfingsten
08.07.2027 - 18.08.2027  # Sommer`;

const S = {
  user: null, cats: [], settings: null, running: null,
  history: [], allOpen: false, sel: null, view: "today", day: C.startOfDay(new Date()), weekStart: C.startOfWeek(new Date()), trendWeeks: 12,
};
const $ = (sel, root = document) => root.querySelector(sel);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const catById = (id) => S.cats.find((c) => c.id === id);
const catGroup = (id) => C.groupOf(catById(id), S.settings?.params?.gruppen);
const catColor = (id) => `var(--g-${catGroup(id)})`;
const GROUP_HEX = { b: "#a9d0f5", y: "#ffdf86", p: "#f8b1a5", w: "#d3e6d2" }; // nur für die Pflichtspalte „color“ neuer Tätigkeiten
// Trennstellen für lange Wörter, damit Namen in schmale Flächen passen (nur Anzeige)
const nameHtml = (name) => esc(name)
  .replace(/(Vertretungs)(?=bereitschaft)|(Dienst)(?=besprechung)|(Nach)(?=bereitung)|(Jahrgangs)(?=leitung)/g, "$&&shy;")
  .replace(/\//g, "/<wbr>");
const icon = (path) => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${path}</svg>`;
const IC = { prev: icon('<path d="M14.5 6l-6 6 6 6"/>'), next: icon('<path d="M9.5 6l6 6-6 6"/>'), down: icon('<path d="M6 9.5l6 6 6-6"/>'), plus: icon('<path d="M12 5.5v13M5.5 12h13"/>'), stop: icon('<rect x="6.5" y="6.5" width="11" height="11" rx="2" fill="currentColor"/>') };
const catName = (id) => catById(id)?.name ?? "Ohne Kategorie";
const hm = (d) => `${C.pad(d.getHours())}:${C.pad(d.getMinutes())}`;
const WD = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];
const fmtDate = (d, opts = { weekday: "long", day: "numeric", month: "long" }) => d.toLocaleDateString("de-DE", opts);

function toast(msg, ms = 2600, action = null) {
  const t = $("#toast");
  t.textContent = msg;
  if (action) {
    const b = document.createElement("button");
    b.type = "button"; b.textContent = action.label;
    b.addEventListener("click", () => { t.classList.remove("show"); action.run(); });
    t.append(b);
  }
  t.classList.add("show");
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.remove("show"), ms);
}
const isOffline = (err) => !navigator.onLine || /failed to fetch|networkerror|load failed/i.test(err?.message ?? "");
function fail(err) {
  console.error(err);
  toast(isOffline(err) ? "Keine Verbindung. Bitte Internet prüfen und noch einmal versuchen." : "Fehler: " + (err?.message ?? err), 5000);
}
function loginError(err) {
  if (isOffline(err)) return "Keine Verbindung. Bitte Internet prüfen und noch einmal versuchen.";
  if (err.code === "invalid_credentials" || /invalid login/i.test(err.message)) return "E-Mail oder Passwort stimmt nicht. Bitte noch einmal prüfen.";
  if (err.code === "email_not_confirmed" || /not confirmed/i.test(err.message)) return "Diese E-Mail-Adresse ist noch nicht bestätigt. Bitte den Link in der Bestätigungsmail öffnen.";
  if (err.status === 429) return "Zu viele Versuche. Bitte ein paar Minuten warten.";
  return "Anmeldung gerade nicht möglich. Bitte später noch einmal versuchen.";
}

// ---------------- Auth ----------------
// Nur Anmeldung. Neue Konten sind nicht vorgesehen; gesperrt werden sie in Supabase (siehe README).
$("#login-form").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  const email = $("#login-email").value.trim(), password = $("#login-pass").value;
  const msg = $("#login-msg");
  msg.className = "msg"; msg.textContent = "";
  const btn = $("#login-submit");
  btn.disabled = true; btn.textContent = "Anmelden …";
  try {
    const { error } = await sb.auth.signInWithPassword({ email, password });
    if (error) { console.error(error); msg.textContent = loginError(error); }
  } catch (e) { msg.textContent = loginError(e); }
  finally { btn.disabled = false; btn.textContent = "Anmelden"; }
});

sb.auth.onAuthStateChange((_evt, session) => {
  const u = session?.user ?? null;
  if (u?.id === S.user?.id) return;
  S.user = u;
  if (u) bootstrap().catch(fail);
  else { $("#app").classList.add("hidden"); $("#login").classList.remove("hidden"); }
});

async function bootstrap() {
  $("#login").classList.add("hidden");
  $("#app").classList.remove("hidden");
  await loadCats();
  if (S.cats.length === 0) {
    const rows = DEFAULT_CATS.map(([name, color, is_teaching], i) => ({ name, color, sort: i, is_teaching: !!is_teaching }));
    const { error } = await sb.from("categories").insert(rows);
    if (error) throw error;
    await loadCats();
  }
  await loadSettings();
  await loadRunning();
  await loadHistory();
  render();
  autoSyncUntis();
}

async function loadCats() {
  const { data, error } = await sb.from("categories").select("*").order("sort").order("name");
  if (error) throw error;
  S.cats = data;
}
async function loadSettings() {
  let { data, error } = await sb.from("settings").select("*").maybeSingle();
  if (error) throw error;
  if (!data) {
    const ins = await sb.from("settings").insert({
      target_model: "jahr", weekly_target_hours: 40,
      params: { annual_hours: 1784, ferien: DEFAULT_FERIEN, untis_map: { Vfg: "Verfügung (Vertretungsbereitschaft)" }, deputat: C.DEFAULT_DEPUTAT },
    }).select().single();
    if (ins.error) throw ins.error;
    data = ins.data;
  }
  if (!data.params?.deputat) { // Migration: Deputat-Parameter nachrüsten
    const params = { ...(data.params ?? {}), deputat: C.DEFAULT_DEPUTAT };
    delete params.regelstunden; delete params.anrechnung;
    const up = await sb.from("settings").update({ params }).eq("user_id", data.user_id).select().single();
    if (!up.error) data = up.data;
  }
  S.settings = data;
}
async function loadRunning() {
  const { data, error } = await sb.from("entries").select("*").is("end_at", null).maybeSingle();
  if (error) throw error;
  S.running = hiddenIds.has(data?.id) ? null : data;
}
// Einträge der letzten acht Wochen als Grundlage für die Vorschläge
async function loadHistory() {
  const now = new Date();
  S.history = await fetchEntries(C.addDays(C.startOfDay(now), -56), now);
}
async function fetchEntries(from, to) {
  const { data, error } = await sb.from("entries").select("*")
    .lt("start_at", to.toISOString())
    .or(`end_at.gt."${from.toISOString()}",end_at.is.null`)
    .order("start_at");
  if (error) throw error;
  return data.filter((e) => !hiddenIds.has(e.id));
}

// ---------------- Löschen mit „Rückgängig“ ----------------
// Der Eintrag verschwindet sofort aus der Ansicht, wird aber erst nach Ablauf der Frist in der Datenbank gelöscht.
const UNDO_MS = 6000;
const hiddenIds = new Set();
let pendingDelete = null, deleteRun = Promise.resolve();
function deleteWithUndo(entry) {
  flushDelete();
  pendingDelete = { entry, timer: setTimeout(flushDelete, UNDO_MS) };
  hiddenIds.add(entry.id);
  if (S.running?.id === entry.id) S.running = null;
  toast("Eintrag gelöscht", UNDO_MS, { label: "Rückgängig", run: () => undoDelete(entry) });
  render();
}
function undoDelete(entry) {
  if (pendingDelete?.entry.id !== entry.id) { toast("Der Eintrag ist bereits endgültig gelöscht."); return; }
  clearTimeout(pendingDelete.timer);
  pendingDelete = null;
  hiddenIds.delete(entry.id);
  if (!entry.end_at) S.running = entry;
  toast("Eintrag wiederhergestellt");
  render();
}
// Vor allen weiteren Schreibvorgängen und beim Verlassen der App aufrufen
function flushDelete() {
  if (!pendingDelete) return deleteRun;
  const { entry, timer } = pendingDelete;
  clearTimeout(timer);
  pendingDelete = null; // ab hier kein Rückgängig mehr
  $("#toast button")?.closest(".toast").classList.remove("show");
  deleteRun = deleteRun.then(async () => {
    const { error } = await sb.from("entries").delete().eq("id", entry.id);
    hiddenIds.delete(entry.id);
    if (error) { fail(error); await loadRunning(); render(); }
  }).catch((e) => { hiddenIds.delete(entry.id); fail(e); });
  return deleteRun;
}

// ---------------- Navigation ----------------
document.querySelectorAll(".tabbar button").forEach((b) => b.addEventListener("click", () => {
  S.view = b.dataset.view;
  document.querySelectorAll(".tabbar button").forEach((x) => { x.classList.toggle("active", x === b); if (x === b) x.setAttribute("aria-current", "page"); else x.removeAttribute("aria-current"); });
  render();
  window.scrollTo(0, 0);
}));
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") flushDelete();
  else if (S.user) flushDelete().then(loadRunning).then(render).catch(fail);
});

let renderSeq = 0;
async function render() {
  const seq = ++renderSeq;
  const views = { today: renderToday, week: renderWeek, trends: renderTrends, settings: renderSettings, docs: async () => { setTitle("Rechenregeln", "Deputat & Abrechnung"); return renderDocs(S.settings); } };
  try {
    const html = await views[S.view]();
    if (seq !== renderSeq) return;
    document.body.dataset.view = S.view;
    $("#view").innerHTML = html;
    bindView();
    tickTimer();
  } catch (e) { fail(e); }
}
function setTitle(title, sub = "") { $("#view-title").textContent = title; $("#view-sub").textContent = sub; }

// ---------------- Timer ----------------
async function startTimer(catId) {
  await flushDelete();
  const now = new Date();
  if (S.running) {
    if (S.running.category_id === catId) { toast("Läuft bereits"); return; }
    await finishRunning(now);
  }
  const { data, error } = await sb.from("entries")
    .insert({ start_at: now.toISOString(), category_id: catId, source: "timer" }).select().single();
  if (error) return fail(error);
  S.running = data;
  S.sel = null;
  toast(`Gestartet: ${catName(catId)}`);
  await render();
  window.scrollTo({ top: 0, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
}
async function finishRunning(now = new Date()) {
  const r = S.running;
  if (!r) return;
  const mins = (now - new Date(r.start_at)) / C.MIN;
  if (mins < 1) {
    await sb.from("entries").delete().eq("id", r.id);
    toast("Unter 1 Minute – verworfen");
  } else {
    const { error } = await sb.from("entries").update({ end_at: now.toISOString() }).eq("id", r.id);
    if (error) return fail(error);
    toast(`Gestoppt: ${catName(r.category_id)}: ${C.fmtDur(mins)}`);
  }
  S.running = null;
  loadHistory().catch(() => {}); // Vorschläge aktuell halten
}
let lastMinute = null;
function tickTimer() {
  const el = $("#timer-elapsed");
  if (el && S.running) {
    const sec = Math.max(0, Math.floor((Date.now() - new Date(S.running.start_at)) / 1000));
    el.textContent = `${Math.floor(sec / 3600)}:${C.pad(Math.floor(sec / 60) % 60)}:${C.pad(sec % 60)}`;
  }
  // Tagesstand und Band wachsen im Minutentakt mit, ohne die Seite neu aufzubauen (eine begonnene Notiz bleibt stehen)
  const minute = Math.floor(Date.now() / 60000);
  if (minute !== lastMinute) { lastMinute = minute; updateBoard(); }
}
setInterval(tickTimer, 1000);

// ---------------- Heute ----------------
const swatch = (id) => `<span class="dot" style="background:${catColor(id)}"></span>`;
const timeRange = (e, now = new Date()) => {
  const s = new Date(e.start_at);
  if (!e.end_at) return `seit ${hm(s)}, läuft`;
  return `${hm(s)}–${hm(new Date(e.end_at))}${s > now && e.status !== "ausfall" ? ", geplant" : ""}`;
};
const entryMinutes = (e) => ((e.end_at ? new Date(e.end_at) : new Date()) - new Date(e.start_at)) / C.MIN;

function entryRow(e) {
  const off = e.status === "ausfall";
  const meta = [timeRange(e), e.source === "untis" && "WebUntis", e.ai_assisted && "mit KI", off && "Ausfall, zählt nicht"].filter(Boolean).join(", ");
  return `<li class="${off ? "cancelled" : ""}"><button data-entry="${e.id}">
    ${swatch(e.category_id)}
    <span class="entry-main"><b>${nameHtml(catName(e.category_id))}</b><small>${meta}</small>${e.note ? `<small>${esc(e.note)}</small>` : ""}</span>
    <span class="entry-dur">${C.fmtDur(entryMinutes(e))}</span></button></li>`;
}

// Tagesstand in einem Satz, Wochenstand und Tagesband. Gezählt wird nur, was bis jetzt geleistet ist; spätere Stunden sind „geplant“.
function boardData() {
  const { day, entries } = S.board, now = new Date(), next = C.addDays(day, 1);
  const isToday = C.dateKey(day) === C.dateKey(now), future = day > now;
  const total = (from, to) => C.summarize(C.slice(entries, from, to)).total;
  const done = future ? 0 : Math.round(total(day, C.untilNow(next, now))), soll = Math.round(C.dailyTargetMinutes(day, S.settings));
  const k = C.dateKey(day), weekend = day.getDay() % 6 === 0;
  const free = C.holidayName(k) ?? (C.isFerien(k, C.parseFerien(S.settings.params?.ferien)) ? "Ferien" : weekend ? "Wochenende" : "");
  const t = (m) => C.fmtDur(m);
  const state = future ? (total(day, next) ? `${t(total(day, next))} geplant.` : soll ? `${t(soll)} Soll, noch nichts geplant.` : `${free || "Frei"}: kein Soll.`)
    : !soll ? (done ? `${free || "Frei"}: ${t(done)} gearbeitet.` : `${free || "Frei"}: kein Soll.`)
    : !done ? (isToday ? `Heute stehen ${t(soll)} an.` : `Nichts erfasst, Soll ${t(soll)}.`)
    : done > soll ? `${t(done)} geschafft, ${t(done - soll)} über Soll.`
    : done === soll ? `${t(done)} geschafft. Soll erreicht.`
    : isToday ? `${t(done)} geschafft, noch ${t(soll - done)}.` : `${t(done)} von ${t(soll)} geschafft.`;
  const ws = C.startOfWeek(day), wSoll = C.rangeTargetMinutes(ws, next, S.settings), wDone = total(ws, C.untilNow(next, now));
  const label = `Woche bis ${isToday ? "heute" : fmtDate(day, { weekday: "long" })}`;
  const week = future && ws > now ? "" : wSoll ? `${label}: ${t(wDone)} von ${t(wSoll)} Stunden` : `${label}: ${t(wDone)} Stunden, kein Soll`;
  return { state, week, free, isToday, now, next };
}
const dayEntriesOf = ({ day, entries }) => entries.filter((e) => new Date(e.start_at) < C.addDays(day, 1) && (!e.end_at || new Date(e.end_at) > day));

function bandHtml({ isToday, now, next }) {
  const { day } = S.board, H = 3600000;
  const items = dayEntriesOf(S.board).filter((e) => e.status !== "ausfall").map((e) => ({
    e, a: Math.max(new Date(e.start_at) - day, 0) / H, z: Math.min((e.end_at ? new Date(e.end_at) : now) - day, next - day) / H,
  })).filter((x) => x.z > x.a).sort((x, y) => (x.e.source === "untis") - (y.e.source === "untis") || x.a - y.a);
  const nowH = (now - day) / H;
  const h0 = Math.floor(Math.min(7, ...items.map((x) => x.a), isToday ? nowH : 7)), h1 = Math.ceil(Math.max(21, ...items.map((x) => x.z), isToday ? nowH : 21));
  const pos = (h) => ((h - h0) / (h1 - h0)) * 100;
  const step = h1 - h0 > 16 ? 4 : 2;
  const blocks = items.map(({ e, a, z }) => `<i data-block="${e.id}" class="${S.sel && S.sel !== e.id ? "off" : ""} ${new Date(e.start_at) > now ? "plan" : ""}" style="left:${pos(a)}%;width:max(3px,calc(${pos(z) - pos(a)}% - 1.5px));--c:${catColor(e.category_id)}"></i>`).join("");
  let hours = "";
  for (let h = Math.ceil((h0 + 0.5) / step) * step; h < h1; h += step) hours += `<span style="left:${pos(h)}%">${h}</span>`;
  const sel = items.find((x) => x.e.id === S.sel)?.e;
  const label = items.length ? "Tagesband: " + [...items].sort((x, y) => x.a - y.a).map(({ e }) => `${catName(e.category_id)} ${timeRange(e)}`).join("; ") : "Tagesband, noch leer";
  return `<div class="band" role="img" aria-label="${esc(label)}">${blocks}${isToday ? `<i class="now" style="left:${pos(nowH)}%"></i>` : ""}</div>
    <div class="hours" aria-hidden="true">${hours}</div>
    <p class="pick">${sel ? `<b>${esc(catName(sel.category_id))}</b> ${timeRange(sel)}, ${C.fmtDur(entryMinutes(sel))}` : items.length ? "Block im Band antippen für Details." : isToday ? "Das Band füllt sich über den Tag." : "Keine Einträge an diesem Tag."}</p>`;
}
function updateBoard() {
  if (S.view !== "today" || !S.board || !$("#board-state")) return;
  const b = boardData();
  $("#board-state").textContent = b.state;
  $("#board-week").textContent = b.week;
  $("#board-band").innerHTML = bandHtml(b);
}

function starterHtml() {
  const active = S.cats.filter((c) => !c.archived), r = S.running;
  const tile = (c) => `<button class="tile" data-start="${c.id}" style="--c:${catColor(c.id)}" aria-pressed="${r?.category_id === c.id}">${nameHtml(c.name)}</button>`;
  const { ids, basis } = C.suggest(S.history, active.filter((c) => c.id !== r?.category_id), new Date());
  const why = { zeit: "Vorschläge nach Wochentag und Uhrzeit.", haeufig: "Das hast du zuletzt am häufigsten erfasst.", start: "Antippen startet die Zeit." }[basis];
  const groups = Object.entries(C.GROUPS).map(([g, name]) => {
    const list = active.filter((c) => catGroup(c.id) === g);
    return list.length ? `<div class="group"><p>${name}</p><div class="tiles">${list.map(tile).join("")}</div></div>` : "";
  }).join("");
  return `<section><h2>${r ? "Wechseln zu" : dayEntriesOf(S.board).length ? "Womit machst du weiter?" : "Womit fängst du an?"}</h2>
    <p class="hint">${why}</p>
    <div class="tiles">${ids.map((id) => tile(catById(id))).join("")}</div>
    ${active.length > 4 ? `<button class="more" id="more" aria-expanded="${S.allOpen}" aria-controls="all-cats">Alle Tätigkeiten${IC.down}</button>
    <div id="all-cats" ${S.allOpen ? "" : "hidden"}>${groups}</div>` : ""}</section>`;
}

async function renderToday() {
  const day = S.day, wk = C.startOfWeek(day);
  const entries = await fetchEntries(wk, C.addDays(wk, 7));
  S.board = { day, entries };
  const b = boardData(), r = S.running;
  setTitle("Heute");
  const started = r && new Date(r.start_at);
  const longRun = r && (Date.now() - started) / 3600000 > 10;
  const timer = r && b.isToday ? `
    <div class="run">
      <div class="run-cat">${nameHtml(catName(r.category_id))}, seit ${hm(started)} Uhr${started < C.startOfDay(new Date()) ? ` (${fmtDate(started, { day: "numeric", month: "short" })})` : ""}</div>
      <div class="run-main"><strong id="timer-elapsed">0:00:00</strong><button class="stop" id="run-stop">${IC.stop}Stopp</button></div>
      ${longRun ? '<button class="long-run" id="run-edit">Läuft seit über 10 Stunden. Vergessen? Zeit korrigieren</button>' : ""}
      <div class="run-extra"><input type="text" id="run-note" aria-label="Notiz, keine Schülernamen" placeholder="Notiz (keine Schülernamen)" value="${esc(r.note ?? "")}" maxlength="200">
        <button class="ki" id="run-ai" aria-pressed="${!!r.ai_assisted}">mit KI</button></div>
    </div>` : "";
  const list = dayEntriesOf(S.board).sort((x, y) => new Date(y.start_at) - new Date(x.start_at));
  const tag = b.free && b.free !== "Wochenende" ? ` · ${esc(b.free)}` : "";

  return `<div class="today-view">
    <section class="board" aria-label="Tagesstand">
      <div class="board-in">
        <div class="day-nav"><button data-day="-1" aria-label="Vorheriger Tag">${IC.prev}</button>
          <b>${fmtDate(day)}${tag}</b>
          <button data-day="1" aria-label="Nächster Tag">${IC.next}</button></div>
        <h1 id="board-state">${esc(b.state)}</h1>
        <p class="board-week" id="board-week">${esc(b.week)}</p>
        <div id="board-band">${bandHtml(b)}</div>
        ${b.isToday ? timer : `<button class="to-today" data-day="0">Zurück zu heute</button>`}
      </div>
    </section>
    <div class="rest">
      ${b.isToday ? starterHtml() : ""}
      <section><div class="head"><h2>Einträge</h2><button class="add" id="add-entry">${IC.plus}Nachtrag</button></div>
      ${list.length ? `<ul class="entry-list">${list.map(entryRow).join("")}</ul>` : `<p class="empty">Noch nichts erfasst. ${b.isToday ? "Tippe oben auf eine Tätigkeit oder trage Zeiten nach." : "Mit „Nachtrag“ ergänzt du Zeiten für diesen Tag."}</p>`}</section>
    </div></div>`;
}

// ---------------- Woche ----------------
function lanes(items) { // einfache Spaltenaufteilung für überlappende Blöcke
  const ends = [];
  for (const it of items) {
    let l = ends.findIndex((e) => e <= it.s);
    if (l === -1) { l = ends.length; ends.push(0); }
    ends[l] = it.end; it.lane = l;
  }
  for (const it of items) it.lanes = ends.length;
}

async function renderWeek() {
  const ws = S.weekStart, we = C.addDays(ws, 7);
  setTitle(`KW ${C.isoWeek(ws)}`, `${fmtDate(ws, { day: "numeric", month: "short" })} – ${fmtDate(C.addDays(ws, 6), { day: "numeric", month: "short", year: "numeric" })}`);
  const entries = await fetchEntries(ws, we);
  const now = new Date();
  const sum = C.summarize(C.slice(entries, ws, C.untilNow(we, now)));
  const planned = C.summarize(C.slice(entries, ws > now ? ws : now, we)).total;
  const soll = C.rangeTargetMinutes(ws, we, S.settings);
  const ferien = C.parseFerien(S.settings.params?.ferien);

  // Stundenbereich bestimmen
  let h0 = 7, h1 = 18;
  for (const e of entries) {
    const s = new Date(e.start_at), en = e.end_at ? new Date(e.end_at) : now;
    if (s >= ws) h0 = Math.min(h0, s.getHours());
    if (en <= we) h1 = Math.max(h1, en.getHours() + (en.getMinutes() ? 1 : 0));
  }
  h1 = Math.min(Math.max(h1, h0 + 6), 24);
  const PX = 44, H = (h1 - h0) * PX;

  let heads = '<div class="wg-head"></div>', cols = "";
  for (let i = 0; i < 7; i++) {
    const d = C.addDays(ws, i), n = C.addDays(d, 1), k = C.dateKey(d);
    const dm = C.summarize(C.slice(entries, d, C.untilNow(n, now))).total;
    const hol = C.holidayName(k), fer = C.isFerien(k, ferien);
    heads += `<div class="wg-head ${k === C.dateKey(now) ? "today" : ""}" data-gotoday="${k}" style="cursor:pointer"><b>${WD[i]} ${d.getDate()}.</b><span class="h">${dm ? C.fmtDur(dm) : "–"}</span>${hol ? `<div class="small" title="${esc(hol)}">Feiertag</div>` : fer ? '<div class="small">Ferien</div>' : ""}</div>`;
    const items = entries.map((ent) => {
      const s = Math.max(new Date(ent.start_at).getTime(), d.getTime());
      const end = Math.min(ent.end_at ? new Date(ent.end_at).getTime() : now.getTime(), n.getTime());
      return end > s ? { ent, s, end } : null;
    }).filter(Boolean).sort((a, b) => a.s - b.s);
    lanes(items);
    let blocks = "";
    for (const it of items) {
      const ent = it.ent;
      const top = ((it.s - d) / 3600000 - h0) * PX, height = Math.max(((it.end - it.s) / 3600000) * PX, 14);
      const w = 100 / it.lanes;
      blocks += `<div class="wg-block ${ent.status === "ausfall" ? "cancelled" : ""} ${!ent.end_at ? "running" : ""} ${new Date(ent.start_at) > now ? "plan" : ""}" data-entry="${ent.id}"
        style="top:${top}px;height:${height}px;left:calc(${it.lane * w}% + 2px);width:calc(${w}% - 4px);right:auto;--c:${catColor(ent.category_id)}"
        title="${esc(catName(ent.category_id))} ${hm(new Date(it.s))}–${hm(new Date(it.end))}">${nameHtml(ent.untis_subject || catName(ent.category_id))}${ent.ai_assisted ? " ✦" : ""}</div>`;
    }
    let lines = "";
    for (let h = h0; h <= h1; h++) lines += `<div class="wg-line" style="top:${(h - h0) * PX}px"></div>`;
    const nowLine = k === C.dateKey(now) ? `<div class="wg-now" style="top:${((now - d) / 3600000 - h0) * PX}px"></div>` : "";
    cols += `<div class="wg-col ${fer || hol ? "ferien" : ""}" style="height:${H}px">${lines}${blocks}${nowLine}</div>`;
  }
  let hours = "";
  for (let h = h0; h <= h1; h++) hours += `<div class="wg-hour" style="top:${(h - h0) * PX}px">${h}</div>`;

  const cats = [...sum.byCat.entries()].sort((a, b) => b[1] - a[1]);
  const order = Object.keys(C.GROUPS);
  const bar = [...cats].sort((a, b) => order.indexOf(catGroup(a[0])) - order.indexOf(catGroup(b[0]))).map(([id, m]) => `<div style="width:${(m / sum.total) * 100}%;background:${catColor(id)}" title="${esc(catName(id))}"></div>`).join("");
  const rows = cats.map(([id, m]) => `<tr><td><span class="cat-cell">${swatch(id)}<span>${nameHtml(catName(id))}</span></span></td><td class="num">${C.fmtDur(m)}</td><td class="num">${Math.round((m / sum.total) * 100)} %</td></tr>`).join("");
  const unt = S.cats.find((c) => c.is_teaching), vor = S.cats.find((c) => c.name === "Vor- und Nachbereitung");
  const uM = unt ? sum.byCat.get(unt.id) ?? 0 : 0, vM = vor ? sum.byCat.get(vor.id) ?? 0 : 0;
  const saldo = sum.total - soll;
  const pct = soll ? Math.min((sum.total / soll) * 100, 100) : 100;

  return `
    <div class="week-nav">
      <button class="btn small" data-week="-1" aria-label="Vorherige Woche">${IC.prev}</button>
      <button class="btn small" data-week="0">Diese Woche</button>
      <button class="btn small" data-week="1" aria-label="Nächste Woche">${IC.next}</button>
      <span class="spacer"></span>
      <button class="btn small" id="add-entry">+ Nachtrag</button>
    </div>
    <div class="grid2">
      <div class="card">
        <div class="day-summary">
          <div><div class="muted small">Ist</div><div class="big">${C.fmtDur(sum.total)}</div></div>
          <div><div class="muted small">Soll</div><div class="big muted">${C.fmtDur(soll)}</div></div>
          <div><div class="muted small">Saldo</div><div class="big ${saldo >= 0 ? "saldo-pos" : "saldo-neg"}">${C.fmtDur(saldo, true)}</div></div>
        </div>
        <div class="progress"><div class="${sum.total > soll ? "over" : ""}" style="width:${pct}%"></div></div>
        <div class="small muted" style="margin-top:.6rem">${planned ? `Noch geplant: ${C.fmtDur(planned)} Stunden<br>` : ""}davon mit KI: ${C.fmtDur(sum.ai)} · Unterricht ${C.fmtDur(uM)}${vM ? ` · Vor-/Nachbereitung ${C.fmtDur(vM)} (${(vM / Math.max(uM, 1)).toLocaleString("de-DE", { maximumFractionDigits: 2 })} je Unterrichtsstunde)` : ""}</div>
      </div>
      <div class="card">
        ${sum.total ? `<div class="stackbar">${bar}</div><table class="simple" style="margin-top:.6rem">${rows}</table>` : '<p class="muted">Noch keine Zeiten in dieser Woche.</p>'}
      </div>
    </div>
    ${deputatCard(entries, ws, we)}
    <div class="card" style="overflow-x:auto">
      <div class="week-grid" style="min-width:620px">
        ${heads}
        <div class="wg-hours" style="height:${H}px">${hours}</div>
        ${cols}
      </div>
    </div>`;
}

function deputatCard(entries, from, to) {
  const dep = S.settings.params?.deputat ?? C.DEFAULT_DEPUTAT;
  const ids = new Set(S.cats.filter((c) => (dep.kategorien ?? []).includes(c.name)).map((c) => c.id));
  const r = C.deputatUnits(entries, from, to, ids, +dep.einheit_min || 45);
  const b = C.deputatBilanz(r.units, dep);
  const n3 = (v) => v.toLocaleString("de-DE", { minimumFractionDigits: 3, maximumFractionDigits: 3 });
  return `<div class="card">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:.5rem"><h3 style="margin:0">Deputat (Untis-Logik)</h3><button class="btn small" data-open-docs>Rechenregeln</button></div>
      <div class="day-summary" style="margin-top:.6rem">
        <div><div class="muted small">Unterricht (${r.count} Einheiten, ${C.fmtDur(r.minutes)} h)</div><div class="big">${n3(b.units)}</div></div>
        <div><div class="muted small">+ Anrechnung</div><div class="big muted">${n3(b.anr)}</div></div>
        <div><div class="muted small">− Verpflichtung</div><div class="big muted">${n3(b.regel)}</div></div>
        <div><div class="muted small">= Wochensaldo</div><div class="big ${b.saldo >= 0 ? "saldo-pos" : "saldo-neg"}">${b.saldo >= 0 ? "+" : "−"}${n3(Math.abs(b.saldo))}</div></div>
      </div>
      <p class="small muted">Faktor = Minuten ÷ 45 (40 Min. = 0,889 · 30 Min. = 0,667). Nur WebUntis-Stunden, Ausfälle zählen nicht. In Ferien- und Feiertagswochen ist der Saldo naturgemäß negativ.</p>
    </div>`;
}

// ---------------- Trends ----------------
async function renderTrends() {
  const nWeeks = S.trendWeeks;
  const thisWeek = C.startOfWeek(new Date());
  const from = S.trendWeeks === "sj" ? C.startOfWeek(C.schoolYearStart(new Date())) : C.addDays(thisWeek, -7 * (nWeeks - 1));
  const to = C.addDays(thisWeek, 7);
  setTitle("Trends", S.trendWeeks === "sj" ? "Schuljahr" : `letzte ${nWeeks} Wochen`);
  const entries = await fetchEntries(from, to);
  const now = new Date();
  const ferien = C.parseFerien(S.settings.params?.ferien);

  const weeks = [];
  for (let w = new Date(from); w < to; w = C.addDays(w, 7)) {
    const we = C.addDays(w, 7);
    const segs = C.slice(entries, w, C.untilNow(we, now));
    const isCur = C.dateKey(w) === C.dateKey(thisWeek);
    const soll = C.rangeTargetMinutes(w, isCur ? C.addDays(C.startOfDay(now), 1) : we, S.settings);
    const ferienDays = [0, 1, 2, 3, 4].filter((i) => C.isFerien(C.dateKey(C.addDays(w, i)), ferien)).length;
    weeks.push({ w, segs, ist: C.summarize(segs).total, soll, isCur, ferien: ferienDays >= 3 });
  }
  const allSegs = weeks.flatMap((x) => x.segs);
  const total = C.summarize(allSegs);
  const sollTotal = weeks.reduce((a, x) => a + x.soll, 0);
  const tracked = weeks.filter((x) => x.ist > 0).length || 1;

  // Säulendiagramm Ist vs. Soll
  // Gezeichnet wird in echter Pixelbreite, damit die Beschriftung auf jedem Gerät lesbar bleibt.
  const Hc = 230, padL = 30, padB = 26, padT = 10;
  const maxM = Math.max(60 * 50, ...weeks.map((x) => Math.max(x.ist, x.soll))) * 1.05;
  const y = (m) => padT + (Hc - padT - padB) * (1 - m / maxM);
  const drawBars = (W) => {
  const bw = (W - padL) / weeks.length;
  const every = Math.ceil(22 / bw);
  let svg = "";
  for (let h = 0; h <= maxM / 60; h += 10) svg += `<line x1="${padL}" x2="${W}" y1="${y(h * 60)}" y2="${y(h * 60)}" stroke="var(--line)"/><text x="${padL - 6}" y="${y(h * 60) + 4}" text-anchor="end">${h}</text>`;
  weeks.forEach((x, i) => {
    const bx = padL + i * bw;
    if (x.ferien) svg += `<rect x="${bx}" y="${padT}" width="${bw}" height="${Hc - padT - padB}" fill="rgb(245 158 11 / .1)"/>`;
    svg += `<rect x="${bx + bw * 0.18}" y="${y(x.ist)}" width="${bw * 0.64}" height="${y(0) - y(x.ist)}" rx="3" fill="${x.ist > x.soll ? "var(--accent)" : "var(--brand)"}" opacity="${x.isCur ? 0.55 : 1}"><title>KW ${C.isoWeek(x.w)}: ${C.fmtDur(x.ist)} (Soll ${C.fmtDur(x.soll)})</title></rect>`;
    svg += `<line x1="${bx + bw * 0.08}" x2="${bx + bw * 0.92}" y1="${y(x.soll)}" y2="${y(x.soll)}" stroke="var(--text)" stroke-width="2"/>`;
    if ((weeks.length - 1 - i) % every === 0) svg += `<text x="${bx + bw / 2}" y="${Hc - 8}" text-anchor="middle">${C.isoWeek(x.w)}</text>`;
  });
  return `<svg class="chart" width="${W}" height="${Hc}" role="img" aria-label="Wochenstunden im Vergleich zum Soll">${svg}</svg>`;
  };
  const barChart = `<div data-chart="bars" style="height:${Hc}px"></div>
    <div class="legend"><span><span class="dot" style="background:var(--brand)"></span>Ist ≤ Soll</span><span><span class="dot" style="background:var(--accent)"></span>Ist > Soll</span><span>━ Soll</span><span><span class="dot" style="background:rgb(245 158 11 / .3)"></span>Ferienwoche</span></div>`;

  // Heatmap Wochentag × Stunde (Ø Minuten je Woche)
  const grid = C.heatmap(allSegs);
  const maxCell = Math.max(1, ...grid.flat());
  const ch = 24, hx = 26, Hh = 20 + 7 * ch;
  const drawHeat = (W) => {
  const cw = (W - hx) / 19, every = cw < 20 ? 3 : 1;
  let hsvg = "";
  for (let h = 6 - (every === 1); h < 24; h += every) hsvg += `<text x="${hx + (h - 5) * cw + cw / 2}" y="12" text-anchor="middle">${h}</text>`;
  grid.forEach((row, d) => {
    hsvg += `<text x="0" y="${20 + d * ch + 16}">${WD[d]}</text>`;
    for (let h = 5; h < 24; h++) {
      const v = row[h], a = v / maxCell;
      hsvg += `<rect class="heat-cell" x="${hx + (h - 5) * cw}" y="${20 + d * ch}" width="${cw}" height="${ch}" fill="${v ? `color-mix(in srgb, var(--brand) ${Math.round(18 + a * 82)}%, var(--line))` : "var(--line)"}" rx="3"><title>${WD[d]} ${h}–${h + 1} Uhr: Ø ${Math.round(v / tracked)} Min./Woche</title></rect>`;
    }
  });
  return `<svg class="chart" width="${W}" height="${Hh}" role="img" aria-label="Arbeitszeit nach Wochentag und Uhrzeit">${hsvg}</svg>`;
  };
  const heat = `<div data-chart="heat" style="height:${Hh}px"></div>`;
  S.charts = { bars: drawBars, heat: drawHeat };

  // Abend / Wochenende / Ferien
  let evening = 0, weekend = 0, inFerien = 0;
  for (const s of allSegs) {
    for (let a = s.start; a < s.end;) {
      const d = new Date(a), b = Math.min(s.end, new Date(d).setMinutes(60, 0, 0));
      const m = (b - a) / C.MIN;
      if (d.getHours() >= 18 || d.getHours() < 6) evening += m;
      if (d.getDay() === 0 || d.getDay() === 6) weekend += m;
      if (C.isFerien(C.dateKey(d), ferien)) inFerien += m;
      a = b;
    }
  }
  const share = (m) => (total.total ? Math.round((m / total.total) * 100) : 0) + " %";
  const cats = [...total.byCat.entries()].sort((a, b) => b[1] - a[1]);
  const catRows = cats.map(([id, m]) => `<tr><td><span class="cat-cell">${swatch(id)}<span>${nameHtml(catName(id))}</span></span></td><td class="num">${C.fmtHours(m)} h</td><td class="num">${C.fmtDur(m / tracked)}</td><td class="num">${share(m)}</td></tr>`).join("");
  const opt = (v, l) => `<option value="${v}" ${String(S.trendWeeks) === String(v) ? "selected" : ""}>${l}</option>`;
  const saldo = total.total - sollTotal;

  return `
    <div class="week-nav"><select id="trend-range" style="width:auto">${opt(4, "4 Wochen")}${opt(8, "8 Wochen")}${opt(12, "12 Wochen")}${opt(26, "26 Wochen")}${opt("sj", "Schuljahr")}</select></div>
    <div class="card">
      <div class="day-summary">
        <div><div class="muted small">Ist gesamt</div><div class="big">${C.fmtHours(total.total)} h</div></div>
        <div><div class="muted small">Soll gesamt</div><div class="big muted">${C.fmtHours(sollTotal)} h</div></div>
        <div><div class="muted small">Saldo</div><div class="big ${saldo >= 0 ? "saldo-pos" : "saldo-neg"}">${C.fmtDur(saldo, true)}</div></div>
        <div><div class="muted small">Ø je erfasster Woche</div><div class="big">${C.fmtDur(total.total / tracked)}</div></div>
      </div>
    </div>
    <div class="card"><h3>Wochenstunden: Ist und Soll</h3>${barChart}</div>
    <div class="grid2">
      <div class="card"><h3>Wann arbeite ich? (Ø Minuten je Woche)</h3>${heat}
        <div class="kv" style="margin-top:.8rem">
          <span>Abends/nachts (18–6 Uhr)</span><b>${C.fmtHours(evening)} h · ${share(evening)}</b>
          <span>Wochenende</span><b>${C.fmtHours(weekend)} h · ${share(weekend)}</b>
          <span>In den Ferien</span><b>${C.fmtHours(inFerien)} h · ${share(inFerien)}</b>
          <span>Mit KI-Unterstützung</span><b>${C.fmtHours(total.ai)} h · ${share(total.ai)}</b>
        </div>
      </div>
      <div class="card"><h3>Tätigkeiten</h3>
        ${cats.length ? `<table class="simple"><tr><th></th><th class="num">Summe</th><th class="num">Ø/Woche</th><th class="num">Anteil</th></tr>${catRows}</table>` : '<p class="muted">Noch keine Daten.</p>'}
      </div>
    </div>`;
}

// ---------------- Einstellungen ----------------
const groupSelect = (value, attrs) => `<select ${attrs}>${Object.entries(C.GROUPS).map(([g, n]) => `<option value="${g}" ${g === value ? "selected" : ""}>${n}</option>`).join("")}</select>`;
async function renderSettings() {
  setTitle("Einstellungen", S.user?.email ?? "");
  const st = S.settings, p = st.params ?? {}, dep = p.deputat ?? C.DEFAULT_DEPUTAT;
  const sy = C.schoolYearStart(new Date());
  const days = C.schoolDaysInYear(sy, C.parseFerien(p.ferien));
  const perDay = ((p.annual_hours ?? 1784) * 60) / (days || 1);
  const mapText = Object.entries(p.untis_map ?? {}).map(([k, v]) => `${k} = ${v}`).join("\n");
  const catRows = S.cats.map((c) => `
    <div class="cat-row ${c.archived ? "archived" : ""}" data-cat="${c.id}">
      <input type="text" value="${esc(c.name)}" data-field="name" aria-label="Name der Tätigkeit">
      ${swatch(c.id)}${groupSelect(catGroup(c.id), `data-group="${c.id}" aria-label="Gruppe von ${esc(c.name)}"`)}
      <button class="btn small" data-archive="${c.id}">${c.archived ? "Aktivieren" : "Ausblenden"}</button>
    </div>`).join("");

  return `
    <div class="card">
      <button class="btn primary" data-open-docs style="width:100%">Rechenregeln &amp; Dokumentation</button>
    </div>

    <div class="card">
      <h3>Deputat (Unterrichtsverpflichtung)</h3>
      <div class="row2">
        <label>Regelstundenzahl (Std./Woche)<input type="number" step="0.5" id="d-regel" value="${dep.regelstunden ?? 24.5}"></label>
        <label>Minuten je Unterrichtsstunde<input type="number" step="1" id="d-einheit" value="${dep.einheit_min ?? 45}"></label>
      </div>
      <label style="margin-top:.6rem">Anrechnungsstunden (je Zeile „Funktion = Stunden“)<textarea id="d-anr" style="min-height:4.5rem">${esc((dep.anrechnungen ?? []).map((a) => `${a.name} = ${String(a.std).replace(".", ",")}`).join("\n"))}</textarea></label>
      <details><summary>Welche Tätigkeiten zählen? (${(dep.kategorien ?? []).length} ausgewählt)</summary>
      ${S.cats.filter((c) => !c.archived).map((c) => `<label class="check small"><input type="checkbox" data-depcat="${esc(c.name)}" ${(dep.kategorien ?? []).includes(c.name) ? "checked" : ""}> ${esc(c.name)}</label>`).join("")}</details>
      <div class="settings-actions"><button class="btn primary" id="d-save">Speichern</button></div>
    </div>

    <div class="card">
      <h3>Soll-Arbeitszeit (Zeitstunden)</h3>
      <label class="check"><input type="radio" name="model" value="jahr" ${st.target_model === "jahr" ? "checked" : ""}> Jahresmodell: Jahresarbeitszeit auf Schultage verteilt (Ferien = Soll 0)</label>
      <label class="check" style="margin-top:.4rem"><input type="radio" name="model" value="woche" ${st.target_model === "woche" ? "checked" : ""}> Wochenmodell: jede Woche gleich (auch in den Ferien)</label>
      <div class="row2" style="margin-top:.8rem">
        <label>Jahresarbeitszeit (h)<input type="number" step="1" id="s-annual" value="${p.annual_hours ?? 1784}"></label>
        <label>Wochenarbeitszeit (h)<input type="number" step="0.5" id="s-weekly" value="${st.weekly_target_hours}"></label>
      </div>
      <div class="kv small" style="margin-top:.8rem">
        <span>Schultage im Schuljahr ${sy.getFullYear()}/${String(sy.getFullYear() + 1).slice(2)}</span><b>${days}</b>
        <span>Soll je Schultag (Jahresmodell)</span><b>${C.fmtDur(perDay)} h</b>
        <span>Soll je volle Schulwoche</span><b>${C.fmtDur(perDay * 5)} h</b>
      </div>
      <p class="small muted">Jahresarbeitszeit 1.784 h = Normwert des Expertengremiums Niedersachsen (40-h-Woche, auf Schulwochen umgerechnet). Details unter Rechenregeln, Punkt 8.</p>
      <label style="margin-top:.6rem">Ferien (je Zeile „TT.MM.JJJJ - TT.MM.JJJJ“ oder ein Tag; # = Kommentar)<textarea id="s-ferien">${esc(p.ferien ?? "")}</textarea></label>
      <div class="settings-actions"><button class="btn primary" id="s-save">Speichern</button></div>
    </div>

    <div class="card">
      <h3>WebUntis</h3>
      <label>Persönlicher iCal-Link (WebUntis → Profil → Freigaben)<input type="password" id="s-untis" value="${esc(st.untis_ical_url ?? "")}" placeholder="https://…webuntis.com/WebUntis/ical_export?…" autocomplete="off"></label>
      <label style="margin-top:.6rem">Fach → Tätigkeit (je Zeile „Kürzel = Tätigkeit“; nicht genannte Kürzel wie TZ = Trainingszeit oder LZ = Lesezeit zählen als Unterricht; ohne Fach: Aufsichten)<textarea id="s-map" placeholder="Vfg = Verfügung (Vertretungsbereitschaft)">${esc(mapText)}</textarea></label>
      <p class="small muted">Letzter Abgleich: ${st.untis_last_sync ? new Date(st.untis_last_sync).toLocaleString("de-DE") : "noch nie"} · Abgleich automatisch beim Öffnen (alle 6 h). Vergangene Stunden außerhalb des Feeds bleiben eingefroren; fehlt eine Stunde im Feed, wird sie als Ausfall markiert.</p>
      <div class="settings-actions"><button class="btn" id="s-untis-save">Speichern</button><button class="btn primary" id="s-sync">Jetzt abgleichen</button></div>
    </div>

    <div class="card">
      <h3>Tätigkeiten</h3>
      <details id="cat-details" ${S.catsOpen ? "open" : ""}><summary>${S.cats.filter((c) => !c.archived).length} Tätigkeiten bearbeiten</summary>
      ${catRows}
      <div class="cat-row"><input type="text" id="new-name" placeholder="Neue Tätigkeit" aria-label="Name der neuen Tätigkeit"><span></span>${groupSelect("w", 'id="new-group" aria-label="Gruppe der neuen Tätigkeit"')}<button class="btn small" id="new-cat">Hinzufügen</button></div>
      <p class="small muted">Die Gruppe bestimmt die Farbe. Änderungen werden sofort gespeichert.</p></details>
    </div>

    <div class="card">
      <h3>Daten</h3>
      <div class="settings-actions">
        <button class="btn" id="s-csv">CSV-Export (alle Einträge)</button>
        <button class="btn danger" id="s-logout">Abmelden</button>
      </div>
      <p class="small muted">Hinweis: Kostenlose Supabase-Projekte pausieren nach 7 Tagen ohne Nutzung – bei täglicher Erfassung kein Thema.</p>
    </div>`;
}

// Link aus dem Eingabefeld; der Server prüft beim Abgleich noch einmal selbst
function readUntisUrl() {
  const url = $("#s-untis").value.trim();
  if (url && !C.isUntisUrl(url)) throw new Error("Der Link muss mit https:// beginnen und zu webuntis.com gehören.");
  return url || null;
}
async function saveSettings(patch, paramsPatch) {
  const params = { ...(S.settings.params ?? {}), ...(paramsPatch ?? {}) };
  const { data, error } = await sb.from("settings").update({ ...patch, params }).eq("user_id", S.user.id).select().single();
  if (error) throw error;
  S.settings = data;
}

async function syncUntis(manual = false) {
  if (!S.settings?.untis_ical_url) { if (manual) toast("Erst den iCal-Link speichern."); return; }
  await flushDelete();
  if (manual) toast("WebUntis wird abgeglichen …");
  const { data, error } = await sb.functions.invoke("untis-sync", { method: "POST" });
  if (error || data?.error) {
    let msg = data?.error ?? error?.message;
    try { msg = (await error.context.json()).error ?? msg; } catch { /* ignore */ }
    if (manual) toast("WebUntis: " + msg, 5000);
    return;
  }
  S.settings.untis_last_sync = new Date().toISOString();
  if (manual) toast(`WebUntis: ${data.inserted} neu, ${data.updated} aktualisiert, ${data.cancelled} Ausfall`);
  render();
}
function autoSyncUntis() {
  const last = S.settings?.untis_last_sync ? new Date(S.settings.untis_last_sync) : 0;
  if (S.settings?.untis_ical_url && Date.now() - last > 6 * 3600000) syncUntis(false).catch(() => {});
}

async function exportCsv() {
  await flushDelete();
  const { data, error } = await sb.from("entries").select("*").order("start_at");
  if (error) return fail(error);
  const q = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const head = ["Datum", "Beginn", "Ende", "Minuten", "Tätigkeit", "Quelle", "KI", "Status", "Notiz"];
  const lines = data.map((e) => {
    const s = new Date(e.start_at), en = e.end_at ? new Date(e.end_at) : null;
    return [C.dateKey(s), hm(s), en ? hm(en) : "", en ? Math.round((en - s) / C.MIN) : "", catName(e.category_id), e.source, e.ai_assisted ? "ja" : "nein", e.status, e.note].map(q).join(";");
  });
  const blob = new Blob(["﻿" + [head.map(q).join(";"), ...lines].join("\n")], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `arbeitszeit_${C.dateKey(new Date())}.csv`;
  a.click();
}

// ---------------- Eintrag-Dialog ----------------
let editing = null;
async function openEntry(entry, presetDay) {
  editing = entry;
  const dlg = $("#entry-dialog");
  $("#entry-title").textContent = entry ? (entry.end_at ? "Eintrag bearbeiten" : "Laufenden Eintrag bearbeiten") : "Nachtrag";
  const choices = S.cats.filter((c) => !c.archived || c.id === entry?.category_id);
  $("#f-cat").innerHTML = Object.entries(C.GROUPS).map(([g, name]) => {
    const list = choices.filter((c) => catGroup(c.id) === g);
    return list.length ? `<optgroup label="${name}">${list.map((c) => `<option value="${c.id}">${esc(c.name)}</option>`).join("")}</optgroup>` : "";
  }).join("");
  const s = entry ? new Date(entry.start_at) : (() => { const d = new Date(presetDay ?? new Date()); const n = new Date(); d.setHours(n.getHours() - 1, 0, 0, 0); return d; })();
  const e = entry?.end_at ? new Date(entry.end_at) : entry ? null : new Date(s.getTime() + 3600000);
  $("#f-date").value = C.dateKey(s);
  $("#f-from").value = hm(s);
  $("#f-to").value = e ? hm(e) : "";
  $("#f-to").required = !!(e || !entry);
  $("#f-cat").value = entry?.category_id ?? S.cats.find((c) => c.name === "Vor- und Nachbereitung")?.id ?? S.cats[0]?.id;
  $("#f-note").value = entry?.note ?? "";
  $("#f-ai").checked = !!entry?.ai_assisted;
  const isUntis = entry?.source === "untis";
  $("#f-ausfall-wrap").classList.toggle("hidden", !isUntis);
  $("#f-ausfall").checked = entry?.status === "ausfall";
  $("#f-source").textContent = isUntis ? `Aus WebUntis${entry.untis_room ? " · Raum " + entry.untis_room : ""}. Nach dem Bearbeiten wird dieser Eintrag beim Abgleich nicht mehr überschrieben.` : entry && !entry.end_at ? "Feld „Bis“ leer lassen, damit der Timer weiterläuft." : "";
  $("#f-delete").classList.toggle("hidden", !entry);
  $("#f-msg").textContent = "";
  dlg.showModal();
}
$("#f-cancel").addEventListener("click", () => $("#entry-dialog").close());
$("#f-delete").addEventListener("click", () => {
  if (!editing) return;
  $("#entry-dialog").close();
  deleteWithUndo(editing);
});
$("#entry-form").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  const [y, m, d] = $("#f-date").value.split("-").map(Number);
  const [fh, fm] = $("#f-from").value.split(":").map(Number);
  const start = new Date(y, m - 1, d, fh, fm);
  let end = null;
  if ($("#f-to").value) {
    const [th, tm] = $("#f-to").value.split(":").map(Number);
    end = new Date(y, m - 1, d, th, tm);
    if (end <= start) end = C.addDays(end, 1); // über Mitternacht
    if ((end - start) / 3600000 > 16) { $("#f-msg").textContent = "Mehr als 16 Stunden – bitte prüfen."; return; }
  }
  if (!end && !(editing && !editing.end_at)) { $("#f-msg").textContent = "Bitte Ende angeben."; return; }
  if (!end && start > new Date()) { $("#f-msg").textContent = "Start liegt in der Zukunft."; return; }
  const row = {
    start_at: start.toISOString(), end_at: end ? end.toISOString() : null,
    category_id: $("#f-cat").value, note: $("#f-note").value.trim() || null, ai_assisted: $("#f-ai").checked,
  };
  await flushDelete();
  let res;
  if (editing) {
    if (editing.source === "untis") { row.user_modified = true; row.status = $("#f-ausfall").checked ? "ausfall" : "ok"; }
    res = await sb.from("entries").update(row).eq("id", editing.id).select().single();
  } else {
    res = await sb.from("entries").insert({ ...row, source: "manual" }).select().single();
  }
  if (res.error) { $("#f-msg").textContent = res.error.message; return; }
  if (editing && S.running?.id === editing.id) S.running = res.data.end_at ? null : res.data;
  $("#entry-dialog").close();
  toast("Gespeichert");
  render();
});

// ---------------- Event-Bindung je Ansicht ----------------
const chartObserver = new ResizeObserver((items) => items.forEach(({ target }) => drawChart(target)));
function drawChart(el) {
  const w = Math.floor(el.clientWidth);
  if (w && el.dataset.w !== String(w)) { el.dataset.w = w; el.innerHTML = S.charts[el.dataset.chart](w); }
}
function bindView() {
  const v = $("#view");
  chartObserver.disconnect();
  v.querySelectorAll("[data-chart]").forEach((el) => { drawChart(el); chartObserver.observe(el); });
  v.querySelectorAll("[data-start]").forEach((b) => b.addEventListener("click", () => startTimer(b.dataset.start)));
  v.querySelectorAll("[data-day]").forEach((b) => b.addEventListener("click", () => {
    const n = +b.dataset.day;
    S.sel = null;
    S.day = n === 0 ? C.startOfDay(new Date()) : C.addDays(S.day, n);
    render();
  }));
  v.querySelectorAll("[data-week]").forEach((b) => b.addEventListener("click", () => {
    const n = +b.dataset.week;
    S.weekStart = n === 0 ? C.startOfWeek(new Date()) : C.addDays(S.weekStart, 7 * n);
    render();
  }));
  v.querySelectorAll("[data-gotoday]").forEach((b) => b.addEventListener("click", () => {
    S.sel = null;
    S.day = C.fromKey(b.dataset.gotoday);
    $('.tabbar [data-view="today"]').click();
  }));
  v.querySelectorAll("[data-entry]").forEach((el) => el.addEventListener("click", async () => {
    const { data, error } = await sb.from("entries").select("*").eq("id", el.dataset.entry).single();
    if (error) return fail(error);
    openEntry(data);
  }));
  $("#add-entry", v)?.addEventListener("click", () => openEntry(null, S.view === "today" ? S.day : null));

  $("#board-band", v)?.addEventListener("click", (e) => {
    const id = e.target.dataset?.block;
    S.sel = id && id !== S.sel ? id : null;
    updateBoard();
  });
  $("#more", v)?.addEventListener("click", (e) => {
    S.allOpen = !S.allOpen;
    $("#all-cats").hidden = !S.allOpen;
    e.currentTarget.setAttribute("aria-expanded", S.allOpen);
  });

  // Timer
  $("#run-stop", v)?.addEventListener("click", async () => { await finishRunning(); render(); });
  $("#run-edit", v)?.addEventListener("click", () => openEntry(S.running));
  $("#run-ai", v)?.addEventListener("click", async (e) => {
    const btn = e.currentTarget, on = !S.running.ai_assisted;
    const { error } = await sb.from("entries").update({ ai_assisted: on }).eq("id", S.running.id);
    if (error) return fail(error);
    S.running.ai_assisted = on;
    btn.setAttribute("aria-pressed", on);
  });
  $("#run-note", v)?.addEventListener("change", async (e) => {
    const { error } = await sb.from("entries").update({ note: e.target.value.trim() || null }).eq("id", S.running.id);
    if (error) return fail(error);
    S.running.note = e.target.value.trim();
    toast("Notiz gespeichert");
  });

  // Trends
  $("#trend-range", v)?.addEventListener("change", (e) => { S.trendWeeks = e.target.value === "sj" ? "sj" : +e.target.value; render(); });

  // Einstellungen
  $("#s-save", v)?.addEventListener("click", async () => {
    try {
      await saveSettings(
        { target_model: v.querySelector('input[name="model"]:checked').value, weekly_target_hours: +$("#s-weekly").value || 40 },
        { annual_hours: +$("#s-annual").value || 1784, ferien: $("#s-ferien").value },
      );
      toast("Gespeichert"); render();
    } catch (e) { fail(e); }
  });
  const readMap = () => Object.fromEntries($("#s-map").value.split("\n").map((l) => l.split("=").map((x) => x.trim())).filter((p) => p.length === 2 && p[0] && p[1]));
  $("#s-untis-save", v)?.addEventListener("click", async () => {
    try { await saveSettings({ untis_ical_url: readUntisUrl() }, { untis_map: readMap() }); toast("Gespeichert"); } catch (e) { fail(e); }
  });
  $("#s-sync", v)?.addEventListener("click", async () => {
    try { await saveSettings({ untis_ical_url: readUntisUrl() }, { untis_map: readMap() }); await syncUntis(true); } catch (e) { fail(e); }
  });
  v.querySelectorAll("[data-group]").forEach((sel) => sel.addEventListener("change", async () => {
    try {
      await saveSettings({}, { gruppen: { ...(S.settings.params?.gruppen ?? {}), [sel.dataset.group]: sel.value } });
      sel.closest(".cat-row").querySelector(".dot").style.background = catColor(sel.dataset.group);
      toast("Gespeichert");
    } catch (e) { fail(e); }
  }));
  v.querySelectorAll(".cat-row[data-cat] input").forEach((inp) => inp.addEventListener("change", async () => {
    const id = inp.closest("[data-cat]").dataset.cat;
    const { error } = await sb.from("categories").update({ [inp.dataset.field]: inp.value.trim() }).eq("id", id);
    if (error) return fail(error);
    await loadCats(); toast("Gespeichert");
  }));
  v.querySelectorAll("[data-archive]").forEach((b) => b.addEventListener("click", async () => {
    const c = catById(b.dataset.archive);
    const { error } = await sb.from("categories").update({ archived: !c.archived }).eq("id", c.id);
    if (error) return fail(error);
    await loadCats(); render();
  }));
  $("#cat-details", v)?.addEventListener("toggle", (e) => { S.catsOpen = e.target.open; });
  $("#new-cat", v)?.addEventListener("click", async () => {
    const name = $("#new-name").value.trim();
    if (!name) return;
    const group = $("#new-group").value;
    const { data, error } = await sb.from("categories").insert({ name, color: GROUP_HEX[group], sort: S.cats.length }).select().single();
    if (error) return fail(error);
    try { await saveSettings({}, { gruppen: { ...(S.settings.params?.gruppen ?? {}), [data.id]: group } }); } catch (e) { fail(e); }
    await loadCats(); render();
  });
  $("#s-csv", v)?.addEventListener("click", exportCsv);
  v.querySelectorAll("[data-open-docs]").forEach((b) => b.addEventListener("click", () => { S.prevView = S.view; S.view = "docs"; render(); window.scrollTo(0, 0); }));
  $("#docs-back", v)?.addEventListener("click", () => { S.view = S.prevView ?? "settings"; render(); });
  $("#d-save", v)?.addEventListener("click", async () => {
    const anrechnungen = $("#d-anr").value.split("\n").map((l) => l.split("=").map((x) => x.trim()))
      .filter((x) => x.length === 2 && x[0] && x[1]).map(([name, std]) => ({ name, std: parseFloat(std.replace(",", ".")) || 0 }));
    const kategorien = [...v.querySelectorAll("[data-depcat]")].filter((x) => x.checked).map((x) => x.dataset.depcat);
    try {
      await saveSettings({}, { deputat: { regelstunden: parseFloat($("#d-regel").value) || 24.5, einheit_min: +$("#d-einheit").value || 45, anrechnungen, kategorien } });
      toast("Gespeichert"); render();
    } catch (e) { fail(e); }
  });
  $("#s-logout", v)?.addEventListener("click", async () => { await flushDelete(); await sb.auth.signOut(); location.reload(); });
}

// Start
const { data: { session } } = await sb.auth.getSession();
if (!session) $("#login").classList.remove("hidden");
