// Ausführen: node test/untis-url.test.mjs
// Prüft die Link-Regel in calc.js und in der Edge Function (samt Weiterleitungen, mit nachgestelltem fetch).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { isUntisUrl } from "../calc.js";

const src = readFileSync(new URL("../supabase/functions/untis-sync/index.ts", import.meta.url), "utf8");
const part = src.slice(src.indexOf("function isUntisUrl"), src.indexOf("Deno.serve"));
const load = (fetch) => new Function("fetch", stripTypeScriptTypes(part) + "\nreturn { isUntisUrl, fetchFeed };")(fetch);

const gut = ["https://webuntis.com/x", "https://schule.webuntis.com/WebUntis/ical_export?token=a", "https://SCHULE.WebUntis.com:443/x"];
const schlecht = ["", "abc", "http://schule.webuntis.com/x", "https://webuntis.com.evil.de/x", "https://evilwebuntis.com/x",
  "https://evil.de/webuntis.com", "https://schule.webuntis.com@evil.de/x", "https://a:b@schule.webuntis.com/x",
  "https://schule.webuntis.com:8443/x", "https://127.0.0.1/x", "https://169.254.169.254/x", "file:///etc/passwd", "https://evil.de\\.webuntis.com/x"];
for (const pruefe of [isUntisUrl, load(null).isUntisUrl]) {
  for (const u of gut) assert.equal(pruefe(u), true, u);
  for (const u of schlecht) assert.equal(pruefe(u), false, u);
}

const lauf = async (antworten, start = "https://a.webuntis.com/1") => {
  const besucht = [];
  const { fetchFeed } = load(async (url, opt) => {
    assert.equal(opt.redirect, "manual"); besucht.push(url);
    const ziel = antworten[url];
    return ziel ? new Response(null, { status: 302, headers: { location: ziel } }) : new Response("ok");
  });
  try { const r = await fetchFeed(start); return { status: r.status, besucht }; } catch (e) { return { fehler: e.message, besucht }; }
};
let r = await lauf({ "https://a.webuntis.com/1": "/2" });
assert.deepEqual(r, { status: 200, besucht: ["https://a.webuntis.com/1", "https://a.webuntis.com/2"] });
r = await lauf({ "https://a.webuntis.com/1": "https://evil.de/x" });
assert.match(r.fehler, /webuntis\.com/); assert.deepEqual(r.besucht, ["https://a.webuntis.com/1"]);
r = await lauf({ "https://a.webuntis.com/1": "/1" });
assert.match(r.fehler, /Weiterleitungen/); assert.equal(r.besucht.length, 4);
r = await lauf({}, "https://evil.de/x");
assert.ok(r.fehler); assert.equal(r.besucht.length, 0);
console.log("Alle Link-Tests bestanden.");
