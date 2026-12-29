import { listings } from "./discovery.mjs";
import express from "express";
import { DatabaseSync } from "node:sqlite";
import {
  randomBytes,
  scryptSync,
  timingSafeEqual,
  createHash,
} from "node:crypto";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const root = path.dirname(fileURLToPath(import.meta.url));
const dbPath = process.env.DB_PATH || path.join(root, "data", "tracker.sqlite");
mkdirSync(path.dirname(dbPath), { recursive: true });
const db = new DatabaseSync(dbPath);
db.exec(`PRAGMA foreign_keys=ON; CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY,email TEXT UNIQUE NOT NULL,name TEXT NOT NULL,password TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY,user_id INTEGER NOT NULL REFERENCES users(id),expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS jobs(id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id),company TEXT NOT NULL,role TEXT NOT NULL,status TEXT NOT NULL,applied TEXT NOT NULL,followup TEXT NOT NULL,notes TEXT NOT NULL,link TEXT NOT NULL,created INTEGER NOT NULL);`);
// Additive migration: do not remove or rewrite existing application records.
if (
  !db
    .prepare("PRAGMA table_info(jobs)")
    .all()
    .some((c) => c.name === "interview_at")
)
  db.exec("ALTER TABLE jobs ADD COLUMN interview_at TEXT NOT NULL DEFAULT ''");
db.exec(`CREATE TABLE IF NOT EXISTS job_events(id INTEGER PRIMARY KEY,job_id INTEGER NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,status TEXT NOT NULL,kind TEXT NOT NULL,at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS idx_job_events_job ON job_events(job_id,at,id);`);
db.prepare(
  "INSERT INTO job_events(job_id,status,kind,at) SELECT j.id,j.status,'Existing status',? FROM jobs j WHERE NOT EXISTS(SELECT 1 FROM job_events e WHERE e.job_id=j.id)",
).run(Date.now());
function event(jobId, status, kind) {
  db.prepare(
    "INSERT INTO job_events(job_id,status,kind,at) VALUES(?,?,?,?)",
  ).run(jobId, status, kind, Date.now());
}
function atomic(fn) {
  db.exec("BEGIN");
  try {
    const value = fn();
    db.exec("COMMIT");
    return value;
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}
function listJobs(uid) {
  const jobs = db
    .prepare(
      "SELECT id,company,role,status,applied,followup,notes,link,created,interview_at FROM jobs WHERE user_id=? ORDER BY created DESC,id DESC",
    )
    .all(uid);
  const events = db
    .prepare(
      "SELECT e.job_id,e.status,e.kind,e.at FROM job_events e JOIN jobs j ON j.id=e.job_id WHERE j.user_id=? ORDER BY e.at DESC,e.id DESC",
    )
    .all(uid);
  const map = new Map();
  for (const e of events) {
    const key = e.job_id;
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(e);
  }
  return jobs.map((j) => ({ ...j, history: map.get(j.id) || [] }));
}
const app = express();
app.disable("x-powered-by");
app.use(express.json({ limit: "32kb" }));
app.use((req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "no-referrer");
  if (
    ["POST", "PATCH", "DELETE"].includes(req.method) &&
    req.headers["sec-fetch-site"] === "cross-site"
  )
    return res.status(403).json({ error: "Cross-site request blocked" });
  next();
});
const hash = (t) => createHash("sha256").update(t).digest("hex");
const passwordHash = (p, salt = randomBytes(16).toString("hex")) =>
  salt + ":" + scryptSync(p, salt, 64).toString("hex");
function validPassword(p, stored) {
  const [salt, h] = stored.split(":");
  return timingSafeEqual(
    Buffer.from(passwordHash(p, salt).split(":")[1], "hex"),
    Buffer.from(h, "hex"),
  );
}
function tokenFrom(req) {
  return (
    req.headers.cookie
      ?.split(";")
      .map((x) => x.trim())
      .find((x) => x.startsWith("sid="))
      ?.slice(4) || ""
  );
}
function session(req, res, next) {
  const t = tokenFrom(req);
  const user =
    t &&
    db
      .prepare(
        "SELECT u.id,u.name,u.email FROM users u JOIN sessions s ON s.user_id=u.id WHERE s.token=? AND s.expires>?",
      )
      .get(hash(t), Date.now());
  if (!user) return res.status(401).json({ error: "Please sign in" });
  req.user = user;
  next();
}
function signIn(res, u) {
  const t = randomBytes(32).toString("hex");
  db.prepare("INSERT INTO sessions VALUES(?,?,?)").run(
    hash(t),
    u.id,
    Date.now() + 7 * 864e5,
  );
  res.cookie("sid", t, {
    httpOnly: true,
    sameSite: "strict",
    secure: process.env.COOKIE_SECURE === "true",
    maxAge: 7 * 864e5,
    path: "/",
  });
  res.json({ id: u.id, name: u.name, email: u.email });
}
const attempts = new Map();
function authLimit(req, res, next) {
  const k = req.ip,
    n = Date.now(),
    past = (attempts.get(k) || []).filter((t) => n - t < 60000);
  if (past.length >= 10)
    return res
      .status(429)
      .json({ error: "Too many attempts. Try again in a minute." });
  attempts.set(k, [...past, n]);
  next();
}
app.post("/api/register", authLimit, (req, res) => {
  const { name, email, password } = req.body || {};
  if (
    typeof name !== "string" ||
    !name.trim() ||
    name.length > 80 ||
    typeof email !== "string" ||
    email.length > 254 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
    typeof password !== "string" ||
    password.length < 8 ||
    password.length > 128
  )
    return res
      .status(400)
      .json({
        error: "Enter a name, valid email and password of 8–128 characters.",
      });
  const normalized = email.trim().toLowerCase();
  if (db.prepare("SELECT id FROM users WHERE email=?").get(normalized))
    return res.status(409).json({ error: "Account already exists" });
  const r = db
    .prepare("INSERT INTO users(email,name,password) VALUES(?,?,?)")
    .run(normalized, name.trim(), passwordHash(password));
  signIn(res, {
    id: Number(r.lastInsertRowid),
    name: name.trim(),
    email: normalized,
  });
});
app.post("/api/login", authLimit, (req, res) => {
  const { email, password } = req.body || {};
  if (
    typeof email !== "string" ||
    typeof password !== "string" ||
    password.length > 128
  )
    return res.status(400).json({ error: "Invalid input" });
  const u = db
    .prepare("SELECT * FROM users WHERE email=?")
    .get(email.trim().toLowerCase());
  if (!u || !validPassword(password, u.password))
    return res.status(401).json({ error: "Incorrect email or password" });
  signIn(res, u);
});
app.post("/api/logout", (req, res) => {
  db.prepare("DELETE FROM sessions WHERE token=?").run(hash(tokenFrom(req)));
  res.clearCookie("sid", { path: "/" }).json({ ok: true });
});
app.get("/api/me", session, (req, res) => res.json(req.user));
const statuses = ["Saved", "Applied", "Interview", "Offer", "Rejected"];
function parseJob(b) {
  const out = {};
  for (const [k, max] of Object.entries({
    company: 100,
    role: 100,
    status: 20,
    applied: 10,
    followup: 10,
    notes: 3000,
    link: 500,
  })) {
    if (typeof b[k] !== "string" || b[k].length > max)
      throw Error("Invalid " + k);
    out[k] = b[k].trim();
  }
  if (!out.company || !out.role || !statuses.includes(out.status))
    throw Error("Company, role and valid status are required");
  for (const k of ["applied", "followup"])
    if (
      out[k] &&
      (!/^\d{4}-\d{2}-\d{2}$/.test(out[k]) ||
        Number.isNaN(Date.parse(out[k])) ||
        new Date(out[k]).toISOString().slice(0, 10) !== out[k])
    )
      throw Error("Invalid date");
  const interview = b.interview_at ?? "";
  if (
    typeof interview !== "string" ||
    (interview &&
      (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(interview) ||
        Number.isNaN(Date.parse(interview))))
  )
    throw Error("Invalid interview date/time");
  out.interview_at = interview;
  if (out.link) {
    try {
      if (!["https:", "http:"].includes(new URL(out.link).protocol))
        throw Error();
    } catch {
      throw Error("Enter a valid website link");
    }
  }
  return out;
}
app.get("/api/jobs", session, (req, res) => res.json(listJobs(req.user.id)));
app.post("/api/jobs", session, (req, res) => {
  try {
    const b = parseJob(req.body);
    const id = atomic(() => {
      const r = db
        .prepare(
          "INSERT INTO jobs(user_id,company,role,status,applied,followup,notes,link,created,interview_at) VALUES(?,?,?,?,?,?,?,?,?,?)",
        )
        .run(
          req.user.id,
          b.company,
          b.role,
          b.status,
          b.applied,
          b.followup,
          b.notes,
          b.link,
          Date.now(),
          b.interview_at,
        );
      const id = Number(r.lastInsertRowid);
      event(id, b.status, "Application added");
      return id;
    });
    res.status(201).json({ ...b, id });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});
app.patch("/api/jobs/:id", session, (req, res) => {
  try {
    const b = parseJob(req.body);
    const old = db
      .prepare("SELECT status,interview_at FROM jobs WHERE id=? AND user_id=?")
      .get(req.params.id, req.user.id);
    if (!old) return res.status(404).json({ error: "Job not found" });
    if (req.body.interview_at === undefined) b.interview_at = old.interview_at;
    atomic(() => {
      db.prepare(
        "UPDATE jobs SET company=?,role=?,status=?,applied=?,followup=?,notes=?,link=?,interview_at=? WHERE id=? AND user_id=?",
      ).run(
        b.company,
        b.role,
        b.status,
        b.applied,
        b.followup,
        b.notes,
        b.link,
        b.interview_at,
        req.params.id,
        req.user.id,
      );
      if (old.status !== b.status)
        event(req.params.id, b.status, "Status changed");
    });
    res.json({ ...b, id: Number(req.params.id) });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});
app.delete("/api/jobs/:id", session, (req, res) => {
  const r = db
    .prepare("DELETE FROM jobs WHERE id=? AND user_id=?")
    .run(req.params.id, req.user.id);
  if (!r.changes) return res.status(404).json({ error: "Job not found" });
  res.json({ ok: true });
});
app.get("/api/background",session,(_req,res)=>res.json({available:false}));
app.get("/api/discovery", session, listings);
app.use("/api", (_req, res) => res.status(404).json({ error: "Not found" }));
app.use(express.static(path.join(root, process.env.JOBTRACK_PREVIEW === "1" ? "dist-v3" : "dist")));
app.use((err, req, res, next) => {
  console.error(err.message);
  res
    .status(err.status || 500)
    .json({
      error: err.status === 400 ? "Invalid request" : "Something went wrong",
    });
});
const port = Number(process.env.PORT || 3000);
app.listen(port, process.env.JOBTRACK_PREVIEW === "1" ? "127.0.0.1" : undefined, () =>
  console.log("JobTrack running on http://localhost:" + port),
);
