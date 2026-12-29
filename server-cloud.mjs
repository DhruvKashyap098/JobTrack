import {background} from "./background.mjs";
import { listings } from "./discovery.mjs";
import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { existsSync, readFileSync } from "node:fs";
const root = path.dirname(fileURLToPath(import.meta.url));
const hosted = process.env.VERCEL === "1";
const site = hosted ? new URL(process.env.JOBTRACK_ORIGIN).origin : null;
const configPath = path.join(root, "cloud-config.json");
const config = !hosted && existsSync(configPath) ? JSON.parse(readFileSync(configPath, "utf8")) : {};
const url = (process.env.SUPABASE_URL || config.url || "").replace(/\/$/, "");
const key = process.env.SUPABASE_PUBLISHABLE_KEY || config.publishableKey;
if (!url || !key) throw new Error("Set Supabase URL and publishable key in .env or cloud-config.json");
const app = express();
app.disable("x-powered-by");
if(hosted)app.set("trust proxy",1);
app.use(express.json({ limit: "32kb" }));
app.use((req, res, next) => {
  res.set("Cache-Control","private, no-store");
  res.set("X-Content-Type-Options", "nosniff");
  res.set("Referrer-Policy", "no-referrer");
  if (
    ["POST", "PATCH", "DELETE"].includes(req.method) &&
    (req.headers["sec-fetch-site"] === "cross-site" || (hosted && (req.headers.origin !== site || req.headers.host !== new URL(site).host)))
  )
    return res.status(403).json({ error: "Cross-site request blocked" });
  next();
});
const secure = hosted || process.env.COOKIE_SECURE === "true",
  cookieOptions = { httpOnly: true, sameSite: "strict", secure, path: "/" };
function cookies(req) {
  return Object.fromEntries(
    (req.headers.cookie || "")
      .split(";")
      .map((x) => x.trim().split("="))
      .filter((x) => x.length === 2),
  );
}
function saveTokens(res, session) {
  res.cookie("jt_access", session.access_token, {
    ...cookieOptions,
    maxAge: Math.max(1, session.expires_in || 3600) * 1000,
  });
  res.cookie("jt_refresh", session.refresh_token, {
    ...cookieOptions,
    maxAge: 7 * 864e5,
  });
}
function clear(res) {
  res.clearCookie("jt_access", cookieOptions);
  res.clearCookie("jt_refresh", cookieOptions);
}
async function call(endpoint, { method = "GET", body, token, prefer } = {}) {
  const res = await fetch(url + endpoint, {
    method,
    headers: {
      apikey: key,
      ...(token ? { Authorization: "Bearer " + token } : {}),
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      ...(prefer ? { Prefer: prefer } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15000),
  });
  let data;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (!res.ok) {
    const e = Error(
      data?.msg ||
        data?.message ||
        data?.error_description ||
        "Cloud request failed",
    );
    e.status = res.status;
    throw e;
  }
  return data;
}
const profile = (u) => ({
  id: u.id,
  email: u.email,
  name: u.user_metadata?.name || u.email?.split("@")[0] || "Student",
});
function route(fn) {
  return async (req, res, next) => {
    try {
      await fn(req, res);
    } catch (e) {
      const status = e.status >= 400 && e.status <= 499 ? e.status : 502;
      res
        .status(status)
        .json({
          error:
            status === 502
              ? "Cloud service unavailable. Try again."
              : e.message,
        });
    }
  };
}
const limit = new Map();
function authLimit(req, res, next) {
  const n = Date.now(),
    k = req.ip,
    p = (limit.get(k) || []).filter((t) => n - t < 60000);
  if (p.length >= 10)
    return res.status(429).json({ error: "Too many attempts; wait a minute." });
  limit.set(k, [...p, n]);
  next();
}
app.post(
  "/api/register",
  authLimit,
  route(async (req, res) => {
    const { name, email, password } = req.body || {};
    if (
      typeof name !== "string" ||
      !name.trim() ||
      name.length > 80 ||
      typeof email !== "string" ||
      email.length > 254 ||
      typeof password !== "string" ||
      password.length < 8 ||
      password.length > 128
    )
      return res
        .status(400)
        .json({
          error: "Enter a name, email, and password with 8–128 characters.",
        });
    const s = await call("/auth/v1/signup"+(hosted?"?redirect_to="+encodeURIComponent(site+"/"):""), {
      method: "POST",
      body: { email: email.trim(), password, data: { name: name.trim() } },
    });
    if (!s?.access_token)
      return res
        .status(202)
        .json({
          confirmationRequired: true,
          message: "Check your email to confirm your account, then sign in.",
        });
    saveTokens(res, s);
    res.json(profile(s.user));
  }),
);
app.post(
  "/api/login",
  authLimit,
  route(async (req, res) => {
    const { email, password } = req.body || {};
    if (
      typeof email !== "string" ||
      typeof password !== "string" ||
      password.length > 128
    )
      return res.status(400).json({ error: "Invalid input" });
    const s = await call("/auth/v1/token?grant_type=password", {
      method: "POST",
      body: { email: email.trim(), password },
    });
    saveTokens(res, s);
    res.json(profile(s.user));
  }),
);
async function session(req, res, next) {
  const c = cookies(req);
  try {
    let token = c.jt_access,
      u;
    if (token) {
      try {
        u = await call("/auth/v1/user", { token });
      } catch (e) {
        if (e.status !== 401 && e.status !== 403) throw e;
      }
    }
    if (!u && c.jt_refresh) {
      const s = await call("/auth/v1/token?grant_type=refresh_token", {
        method: "POST",
        body: { refresh_token: c.jt_refresh },
      });
      saveTokens(res, s);
      token = s.access_token;
      u = s.user;
    }
    if (!u) {
      clear(res);
      return res.status(401).json({ error: "Please sign in" });
    }
    req.token = token;
    req.user = profile(u);
    next();
  } catch (e) {
    if (e.status === 400 || e.status === 401 || e.status === 403) {
      clear(res);
      return res.status(401).json({ error: "Please sign in again" });
    }
    res.status(502).json({ error: "Cloud service unavailable" });
  }
}
app.get("/api/me", session, (req, res) => res.json(req.user));
app.post(
  "/api/logout",
  route(async (req, res) => {
    const c = cookies(req);
    if (c.jt_access) {
      try {
        await call("/auth/v1/logout", { method: "POST", token: c.jt_access });
      } catch {}
    }
    clear(res);
    res.json({ ok: true });
  }),
);
const statusList = ["Saved", "Applied", "Interview", "Offer", "Rejected"];
function payload(b) {
  const z = {};
  for (const [k, max] of Object.entries({
    company: 100,
    role: 100,
    status: 20,
    applied: 10,
    followup: 10,
    notes: 3000,
    link: 500,
    interview_at: 16,
  })) {
    const val = b?.[k] ?? "";
    if (typeof val !== "string" || val.length > max)
      throw Object.assign(Error("Invalid " + k), { status: 400 });
    z[k] = val.trim();
  }
  if (!z.company || !z.role || !statusList.includes(z.status))
    throw Object.assign(Error("Enter company, role and valid status"), {
      status: 400,
    });
  for (const k of ["applied", "followup"])
    if (
      z[k] &&
      (!/^\d{4}-\d{2}-\d{2}$/.test(z[k]) ||
        Number.isNaN(Date.parse(z[k])) ||
        new Date(z[k]).toISOString().slice(0, 10) !== z[k])
    )
      throw Object.assign(Error("Invalid date"), { status: 400 });
  if (
    z.interview_at &&
    (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(z.interview_at) ||
      Number.isNaN(Date.parse(z.interview_at)))
  )
    throw Object.assign(Error("Invalid interview time"), { status: 400 });
  if (z.link) {
    try {
      if (!["http:", "https:"].includes(new URL(z.link).protocol))
        throw Error();
    } catch {
      throw Object.assign(Error("Enter a valid job link"), { status: 400 });
    }
  }
  return z;
}
const rest = "/rest/v1/jobtrack_jobs";
app.get(
  "/api/jobs",
  session,
  route(async (req, res) => {
    const list = await call(
      rest +
        "?select=id,company,role,status,applied,followup,notes,link,created,interview_at,jobtrack_events(status,kind,at)&order=created.desc",
      { token: req.token },
    );
    res.json(
      list.map(({ jobtrack_events, ...j }) => ({
        ...j,
        history: jobtrack_events || [],
      })),
    );
  }),
);
app.post(
  "/api/jobs",
  session,
  route(async (req, res) => {
    const result = await call(rest, {
      method: "POST",
      token: req.token,
      body: payload(req.body),
      prefer: "return=representation",
    });
    res.status(201).json(result[0]);
  }),
);
function jobURL(id) {
  if (!/^\d+$/.test(id))
    throw Object.assign(Error("Invalid id"), { status: 400 });
  return rest + "?id=eq." + id;
}
app.patch(
  "/api/jobs/:id",
  session,
  route(async (req, res) => {
    const list = await call(jobURL(req.params.id), {
      method: "PATCH",
      body: payload(req.body),
      token: req.token,
      prefer: "return=representation",
    });
    if (!list.length) return res.status(404).json({ error: "Job not found" });
    res.json(list[0]);
  }),
);
app.delete(
  "/api/jobs/:id",
  session,
  route(async (req, res) => {
    const list = await call(jobURL(req.params.id), {
      method: "DELETE",
      token: req.token,
      prefer: "return=representation",
    });
    if (!list.length) return res.status(404).json({ error: "Job not found" });
    res.json({ ok: true });
  }),
);
background(app,session,route,call);
app.get("/api/discovery", session, listings);
app.use("/api", (_req, res) => res.status(404).json({ error: "Not found" }));
if(!hosted)app.use(express.static(path.join(root, process.env.JOBTRACK_PREVIEW === "1" ? "dist-v3" : "dist")));
app.use((err, req, res, next) =>
  res.status(err.status || 500).json({ error: "Invalid request" }),
);
const port = Number(process.env.PORT || 3000);
export default app;
if(!hosted)app.listen(port, process.env.JOBTRACK_PREVIEW === "1" ? "127.0.0.1" : undefined, () =>
  console.log("JobTrack cloud mode running on http://localhost:" + port),
);
