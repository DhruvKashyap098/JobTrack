import { parse } from "./src/match.mjs";
const profiles = "/rest/v1/jobtrack_profiles",
  alerts = "/rest/v1/jobtrack_alerts";
function invalid() {
  throw Object.assign(Error("Check skills, filters and alert settings."), {
    status: 400,
  });
}
export function filters(p) {
  if (
    !p ||
    typeof p.skills !== "string" ||
    p.skills.length > 1200 ||
    /[\r\n@]/.test(p.skills) ||
    typeof p.remote !== "boolean"
  )
    invalid();
  const skills = parse(p.skills);
  if (
    !skills.length ||
    skills.some((x) => x.length > 70) ||
    p.skills.split(",").length > 60
  )
    invalid();
  for (const field of ["role", "location"])
    if (typeof p[field] !== "string" || p[field].length > 120) invalid();
  const years = p.years === "" ? null : Number(p.years),
    threshold = Number(p.threshold);
  if (
    (years !== null && (!Number.isInteger(years) || years < 0 || years > 60)) ||
    !Number.isInteger(threshold) ||
    threshold < 0 ||
    threshold > 100
  )
    invalid();
  return {
    skills: skills.join(", "),
    role: p.role.trim(),
    location: p.location.trim(),
    remote: p.remote,
    years,
    threshold,
  };
}
export function background(app, session, route, call) {
  app.all(
    "/api/background",
    session,
    route(async (req, res) => {
      res.set("Cache-Control", "no-store");
      const token = req.token;
      const owner = "?user_id=eq." + encodeURIComponent(req.user.id);
      const read = async () =>
        (
          await call(
            profiles +
              owner +
              "&select=skills,role,location,remote,years,threshold,last_run,outcome",
            { token },
          )
        )[0];
      if (req.method === "GET") {
        const profile = await read();
        const inbox = profile
          ? await call(
              alerts +
                owner +
                "&select=link,company,role,location,board,state,created_at&order=created_at.desc&limit=500",
              { token },
            )
          : [];
        return res.json({
          available: true,
          profile: profile || null,
          inbox,
          owner: req.user.id,
        });
      }
      if (req.body?.owner !== req.user.id)
        return res
          .status(409)
          .json({ error: "Account changed. Reload first." });
      if (req.method === "DELETE") {
        await call(profiles + owner, { token, method: "DELETE" });
      } else if (req.method === "POST" && req.body.enabled === true) {
        const body = filters(req.body.profile);
        const exists = await read();
        await call(profiles + (exists ? owner : ""), {
          token,
          method: exists ? "PATCH" : "POST",
          body,
        });
      } else if (req.method === "PATCH") {
        const { link, company, role, location, board, state } = req.body;
        if (
          ![link, company, role, location, board].every(
            (x) => typeof x === "string",
          ) ||
          !/^https:\/\/jobs\.ashbyhq\.com\/[\w-]+\/[\w-]+\/application$/.test(
            link,
          ) ||
          !["Reviewed", "Saved", "Dismissed", "Unread", "Tracked"].includes(
            state,
          )
        )
          invalid();
        await call(alerts, {
          token,
          method: "POST",
          prefer: "resolution=ignore-duplicates",
          body: {
            link,
            company,
            role: role.slice(0, 300),
            location: location.slice(0, 500),
            board,
            state,
          },
        });
        await call(alerts + owner + "&link=eq." + encodeURIComponent(link), {
          token,
          method: "PATCH",
          body: { state },
        });
      } else invalid();
      res.json({ ok: true });
    }),
  );
}
