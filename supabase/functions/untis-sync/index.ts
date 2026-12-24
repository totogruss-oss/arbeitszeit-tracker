// untis-sync: liest den persönlichen WebUntis-iCal-Export (URL in settings.untis_ical_url)
// und gleicht ihn mit public.entries (source = 'untis') ab.
// Läuft mit dem JWT des Nutzers, d. h. alle Zugriffe unterliegen RLS.
import { createClient } from "npm:@supabase/supabase-js@2.121.0";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const TZ = "Europe/Berlin"; // WebUntis liefert Europe/Vienna – identische Offsets

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });
}

// Offset (Minuten) einer Zeitzone zu einem UTC-Zeitpunkt
function tzOffset(date: Date, tz: string): number {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" })
      .formatToParts(date).map((x) => [x.type, x.value]),
  );
  const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
  return (asUtc - date.getTime()) / 60000;
}
// "20261130T075500" (lokale Zeit) -> ISO UTC
function localToUtc(s: string, tz: string): string {
  const y = +s.slice(0, 4), mo = +s.slice(4, 6) - 1, d = +s.slice(6, 8), h = +s.slice(9, 11), mi = +s.slice(11, 13);
  const guess = Date.UTC(y, mo, d, h, mi);
  let t = guess - tzOffset(new Date(guess), tz) * 60000;
  t = guess - tzOffset(new Date(t), tz) * 60000; // zweiter Durchlauf für Umstellungstage
  return new Date(t).toISOString();
}
function parseIcsTime(line: string): string {
  const v = line.slice(line.indexOf(":") + 1).trim();
  if (v.endsWith("Z")) {
    return new Date(Date.UTC(+v.slice(0, 4), +v.slice(4, 6) - 1, +v.slice(6, 8), +v.slice(9, 11), +v.slice(11, 13), +v.slice(13, 15))).toISOString();
  }
  return localToUtc(v, TZ);
}
const unescape = (s: string) => s.replace(/\\n/g, " ").replace(/\\([,;\\])/g, "$1").trim();

type Ev = { uid: string; start: string; end: string; summary: string; location: string; description: string; cancelled: boolean };

function parseIcs(text: string): Ev[] {
  const lines = text.replace(/\r\n[ \t]/g, "").split(/\r?\n/); // Zeilenfaltung auflösen
  const out: Ev[] = [];
  let cur: Record<string, string> | null = null;
  for (const line of lines) {
    if (line === "BEGIN:VEVENT") cur = {};
    else if (line === "END:VEVENT" && cur) {
      if (cur.UID && cur.DTSTART && cur.DTEND) {
        out.push({
          uid: cur.UID, start: parseIcsTime(cur.DTSTART), end: parseIcsTime(cur.DTEND),
          summary: unescape(cur.SUMMARY ?? ""), location: unescape(cur.LOCATION ?? ""),
          description: unescape(cur.DESCRIPTION ?? ""), cancelled: (cur.STATUS ?? "").toUpperCase() === "CANCELLED",
        });
      }
      cur = null;
    } else if (cur) {
      const key = line.split(/[;:]/, 1)[0];
      if (["DTSTART", "DTEND"].includes(key)) cur[key] = line;
      else cur[key] = line.slice(line.indexOf(":") + 1);
    }
  }
  return out;
}

// Gleiche Regel wie in calc.js
// Nur https-Adressen von webuntis.com (samt Unterdomains), ohne Zugangsdaten und ohne eigenen Port
function isUntisUrl(value: string): boolean {
  try {
    const u = new URL(value);
    return u.protocol === "https:" && !u.username && !u.password && !u.port
      && (u.hostname === "webuntis.com" || u.hostname.endsWith(".webuntis.com"));
  } catch { return false; }
}
// Feed laden; Weiterleitungen nur folgen, wenn auch das Ziel zu webuntis.com gehört
async function fetchFeed(start: string): Promise<Response> {
  let url = start;
  for (let i = 0; i < 4; i++) {
    if (!isUntisUrl(url)) throw new Error("Nur https-Links von webuntis.com sind erlaubt.");
    const res = await fetch(url, { redirect: "manual" });
    const target = res.status >= 300 && res.status < 400 ? res.headers.get("location") : null;
    if (!target) return res;
    await res.body?.cancel();
    url = new URL(target, url).href;
  }
  throw new Error("Zu viele Weiterleitungen bei WebUntis.");
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try {
    const auth = req.headers.get("Authorization");
    if (!auth) return json({ error: "Nicht angemeldet" }, 401);
    const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: auth } },
    });
    const { data: { user } } = await sb.auth.getUser(auth.replace("Bearer ", ""));
    if (!user) return json({ error: "Nicht angemeldet" }, 401);

    const { data: settings } = await sb.from("settings").select("untis_ical_url, params").eq("user_id", user.id).maybeSingle();
    const url = settings?.untis_ical_url;
    if (!url) return json({ error: "Kein WebUntis-iCal-Link hinterlegt (Einstellungen)." }, 400);

    if (!isUntisUrl(url)) return json({ error: "Nur https-Links von webuntis.com sind erlaubt (Einstellungen)." }, 400);
    const res = await fetchFeed(url);
    if (!res.ok) return json({ error: `WebUntis antwortet mit ${res.status}` }, 502);
    const events = parseIcs(await res.text());
    if (events.length === 0) return json({ error: "Feed leer – nichts geändert." }, 200);

    // Kategorien auflösen (Unterricht / Aufsichten + frei zuordenbare Fächer-Zuordnung)
    const { data: cats } = await sb.from("categories").select("id, name").eq("user_id", user.id);
    const byName = new Map((cats ?? []).map((c) => [c.name.toLowerCase(), c.id]));
    const untisMap: Record<string, string> = (settings?.params?.untis_map ?? {}) as Record<string, string>;
    // Regeln: 1) eigene Zuordnung (Einstellungen)  2) ohne Fach: ≤ 25 Min. = Aufsicht, ≥ 4 h = Fahrt/Projekt,
    // sonst Besprechung  3) ESL (Sitzung erweiterte Schulleitung) = Konferenz  4) alles andere = Unterricht
    const pick = (...names: string[]) => names.map((n) => byName.get(n.toLowerCase())).find(Boolean);
    const catFor = (e: Ev) => {
      const mapped = untisMap[e.summary];
      if (mapped && byName.has(mapped.toLowerCase())) return byName.get(mapped.toLowerCase());
      const mins = (new Date(e.end).getTime() - new Date(e.start).getTime()) / 60000;
      if (!e.summary) {
        if (mins <= 25) return pick("Aufsichten", "Unterricht");
        if (mins >= 240) return pick("Fahrten und Projekte", "Unterricht");
        return pick("Konferenzen und Dienstbesprechungen", "Unterricht");
      }
      if (e.summary === "ESL") return pick("Konferenzen und Dienstbesprechungen", "Unterricht");
      return pick("Unterricht");
    };

    // Zeitfenster des Feeds (ganze Tage) – nur darin wird abgeglichen; ältere Einträge bleiben eingefroren
    const starts = events.map((e) => e.start).sort();
    const winFrom = new Date(starts[0]); winFrom.setUTCHours(0, 0, 0, 0);
    const winTo = new Date(starts[starts.length - 1]); winTo.setUTCHours(23, 59, 59, 999);

    const { data: existing } = await sb.from("entries")
      .select("id, external_uid, user_modified, status")
      .eq("user_id", user.id).eq("source", "untis")
      .gte("start_at", winFrom.toISOString()).lte("start_at", winTo.toISOString());
    const exByUid = new Map((existing ?? []).map((x) => [x.external_uid, x]));

    let inserted = 0, updated = 0, cancelled = 0;
    const seen = new Set<string>();
    for (const e of events) {
      const uid = `${e.uid}@${e.start}`;
      seen.add(uid);
      const ex = exByUid.get(uid);
      const row = {
        start_at: e.start, end_at: e.end, untis_subject: e.summary || null,
        untis_group: e.description || null, untis_room: e.location || null,
        status: e.cancelled ? "ausfall" : "ok",
      };
      if (!ex) {
        const { error } = await sb.from("entries").insert({
          ...row, user_id: user.id, source: "untis", external_uid: uid, category_id: catFor(e) ?? null,
          note: [e.summary || e.location || "Termin", e.description].filter(Boolean).join(" · "),
        });
        if (error) throw error;
        inserted++;
      } else if (!ex.user_modified) {
        const { error } = await sb.from("entries").update({ ...row, category_id: catFor(e) ?? null }).eq("id", ex.id);
        if (error) throw error;
        updated++;
      }
    }
    // Im Fenster, aber nicht mehr im Feed -> Ausfall (nicht löschen, nachvollziehbar bleiben)
    for (const ex of existing ?? []) {
      if (!seen.has(ex.external_uid) && !ex.user_modified && ex.status !== "ausfall") {
        await sb.from("entries").update({ status: "ausfall" }).eq("id", ex.id);
        cancelled++;
      }
    }
    await sb.from("settings").update({ untis_last_sync: new Date().toISOString() }).eq("user_id", user.id);
    return json({ ok: true, events: events.length, inserted, updated, cancelled, from: winFrom, to: winTo });
  } catch (err) {
    return json({ error: String((err as Error)?.message ?? err) }, 500);
  }
});
