import { clampAllowedYear, parseIntParam, isValidFiberTeam, FIBER_TEAM_ERROR, statsInc } from "./_common.js";

export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);

  const fiber = parseIntParam(url, "fiber");
  const team  = parseIntParam(url, "team");
  const year  = parseIntParam(url, "year");

  if (!fiber || !team || !year) {
    return new Response(JSON.stringify({ error: "Missing params: fiber, team, year" }), {
      status: 400, headers: { "content-type":"application/json; charset=utf-8" }
    });
  }

  if (!isValidFiberTeam(fiber, team)) {
    return new Response(JSON.stringify({ error: FIBER_TEAM_ERROR }), {
      status: 400, headers: { "content-type":"application/json; charset=utf-8" }
    });
  }

  const yr = clampAllowedYear(year);
  if (!yr.ok) {
    return new Response(JSON.stringify({ error: `year muss ${yr.minYear} bis ${yr.maxYear} sein` }), {
      status: 400, headers: { "content-type":"application/json; charset=utf-8" }
    });
  }

  const qs = `fiber=${encodeURIComponent(fiber)}&team=${encodeURIComponent(team)}&year=${encodeURIComponent(year)}`;
  const icsPath = `/ics?${qs}`;
  const origin = url.origin;
  const httpsUrl = origin + icsPath;

  // iOS Abo: webcal:// (funktioniert mit GET URL, iOS öffnet Kalender-App direkt)
  const webcalUrl = httpsUrl.replace(/^https:\/\//, "webcal://");

  // Android RAW: einfach https (Download/Import als Fallback)
  const rawUrl = httpsUrl;

  // Android Abo: Google Calendar "render?cid=" Trick.
  // webcal:// wird als Parameterwert übergeben (deshalb encodeURIComponent, sonst
  // brechen die enthaltenen "&" aus fiber/team/year die render-URL auf).
  const googleAboUrl = "https://calendar.google.com/calendar/render?cid=" + encodeURIComponent(webcalUrl);

  
  // ---- Stats (D1) ----
  // Counts only REAL "Generieren" triggers (this endpoint).
  try {
    await statsInc(env?.STATS_DB, { fiber, team, year, kind: "generate" });
  } catch (e) {
    // Never break generation if stats fails
    console.log("STATS_DB update failed", e);
  }

return new Response(JSON.stringify({
    ok: true,
    ics_url: icsPath,
    raw_url: rawUrl,
    webcal_url: webcalUrl,
    google_abo_url: googleAboUrl
  }), { headers: { "content-type":"application/json; charset=utf-8" }});
}
