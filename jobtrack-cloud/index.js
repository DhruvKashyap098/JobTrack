import { discover } from "./discovery.mjs";
import { fit, parse, matches } from "./match.mjs";
const origin = Deno.env.get("SUPABASE_URL");
const secret = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
async function db(path, method = "GET", body, prefer = "return=minimal") {
  const r = await fetch(origin + "/rest/v1/" + path, {
    method,
    headers: {
      apikey: secret,
      Authorization: "Bearer " + secret,
      "Content-Type": "application/json",
      Prefer: prefer,
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(8000),
  });
  if (!r.ok) throw Error("Backend " + r.status);
  return r.status === 204 || r.status === 201 ? null : r.json();
}
function selectMatches(profile, jobs) {
  const skills = parse(profile.skills);
  return jobs
    .filter((j) => matches({ ...j, years: null }, profile))
    .map((j) => ({ ...j, ...fit(j, skills) }))
    .filter(
      (j) =>
        j.have.length &&
        j.score >= profile.threshold &&
        matches(j, profile) &&
        /^https:\/\/jobs\.ashbyhq\.com\/[\w-]+\/[\w-]+\/application$/.test(
          j.link,
        ),
    )
    .sort(
      (a, b) =>
        b.score - a.score || Date.parse(b.posted) - Date.parse(a.posted),
    )
    .slice(0, 100)
    .map((j) => ({
      user_id: profile.user_id,
      company: j.company,
      role: j.role.slice(0, 300),
      link: j.link,
      location: j.location.slice(0, 500),
      board: j.board,
    }));
}
Deno.serve(async (req) => {
  const id = req.headers.get("x-jobtrack-ticket");
  if (
    req.method !== "POST" ||
    !id ||
    !/^\w{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i.test(id)
  )
    return new Response("Forbidden", { status: 403 });
  let stage = "ticket";
  try {
    const [ticket] = await db(
      "jobtrack_tickets?ticket=eq." +
        id +
        "&expires=gt." +
        encodeURIComponent(new Date().toISOString()) +
        "&select=probe",
      "DELETE",
      undefined,
      "return=representation",
    );
    if (!ticket) return new Response("Forbidden", { status: 403 });
    stage = "profiles";
    const profiles = ticket.probe
      ? [
          {
            skills: "Python, SQL, React",
            threshold: 1,
            role: "",
            location: "",
            years: "",
            remote: false,
          },
        ]
      : await db(
          "jobtrack_profiles?select=user_id,skills,role,location,years,remote,threshold&order=last_run.asc.nullsfirst&limit=5",
        );
    if (!profiles.length) return Response.json({ ok: true });
    stage = "feeds";
    const feed = await discover().catch(() => null);
    let failed = 0;
    for (const p of profiles) {
      let outcome = feed ? (feed.failed.length ? "partial" : "ok") : "failed";
      try {
        stage = "matching";
        const rows = selectMatches(
          { ...p, years: p.years ?? "" },
          feed?.jobs || [],
        );
        if (ticket.probe)
          return Response.json({
            ok: !!feed,
            boards: 8 - (feed?.failed.length ?? 8),
            listings: feed?.jobs.length ?? 0,
            syntheticMatches: rows.length,
          });
        stage = "insert";
        if (rows.length)
          await db(
            "jobtrack_alerts?on_conflict=user_id,link",
            "POST",
            rows,
            "resolution=ignore-duplicates,return=minimal",
          );
      } catch {
        outcome = "failed";
      }
      if (outcome === "failed") failed++;
      stage = "status";
      await db("jobtrack_profiles?user_id=eq." + p.user_id, "PATCH", {
        last_run: new Date().toISOString(),
        outcome,
      });
    }
    return Response.json({ ok: !failed });
  } catch {
    return Response.json({ ok: false, stage }, { status: 500 });
  }
});
