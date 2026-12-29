import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { scryptSync } from "node:crypto";
test("application CRUD, account isolation, session and persistence", async () => {
  const dir = await mkdtemp(join(tmpdir(), "jobtrack-"));
  let server;
  const port = 34147;
  const base = "http://127.0.0.1:" + port;
  async function start() {
    server = spawn(process.execPath, ["server.mjs"], {
      env: {
        ...process.env,
        PORT: String(port),
        DB_PATH: join(dir, "test.sqlite"),
      },
      stdio: "pipe",
    });
    await new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(Error("Server did not start")), 6000);
      server.stdout.on("data", (d) => {
        if (d.toString().includes("JobTrack running")) {
          clearTimeout(t);
          resolve();
        }
      });
      server.on("exit", (c) => {
        clearTimeout(t);
        reject(Error("Server exited " + c));
      });
    });
  }
  async function stop() {
    if (server && !server.killed)
      await new Promise((r) => {
        server.once("exit", r);
        server.kill();
      });
  }
  async function req(endpoint, method = "GET", body, cookie = "") {
    const response = await fetch(base + "/api" + endpoint, {
      method,
      headers: {
        ...(body ? { "Content-Type": "application/json" } : {}),
        ...(cookie ? { cookie } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    return {
      status: response.status,
      data: await response.json(),
      cookie: response.headers.get("set-cookie")?.split(";")[0],
    };
  }
  try {
    await start();
    assert.equal((await fetch(base)).status, 200);
    assert.equal((await req("/jobs")).status, 401);
    assert.equal((await req("/discovery")).status, 401);
    const a = await req("/register", "POST", {
      name: "Alice",
      email: "alice@example.test",
      password: "password123",
    });
    assert.equal(a.status, 200);
    assert.ok(a.cookie);
    assert.equal(
      (
        await req("/login", "POST", {
          email: "alice@example.test",
          password: "bad",
        })
      ).status,
      401,
    );
    const sample = {
      interview_at: "2027-01-03T10:30",
      company: "Example Co",
      role: "Software Engineer",
      status: "Applied",
      applied: "2026-12-29",
      followup: "2027-01-02",
      notes: "Send portfolio",
      link: "https://example.com",
    };
    const added = await req("/jobs", "POST", sample, a.cookie);
    assert.equal(added.status, 201);
    assert.equal(
      (await req("/jobs", "GET", undefined, a.cookie)).data.length,
      1,
    );
    const b = await req("/register", "POST", {
      name: "Bob",
      email: "bob@example.test",
      password: "password123",
    });
    assert.equal(b.status, 200);
    assert.equal(
      (await req("/jobs", "GET", undefined, b.cookie)).data.length,
      0,
    );
    assert.equal(
      (
        await req(
          "/jobs/" + added.data.id,
          "PATCH",
          { ...sample, status: "Offer" },
          b.cookie,
        )
      ).status,
      404,
    );
    assert.equal(
      (await req("/jobs/" + added.data.id, "DELETE", undefined, b.cookie))
        .status,
      404,
    );
    assert.equal(
      (
        await req(
          "/jobs/" + added.data.id,
          "PATCH",
          { ...sample, status: "Interview" },
          a.cookie,
        )
      ).status,
      200,
    );
    assert.equal(
      (
        await req(
          "/jobs",
          "POST",
          { ...sample, link: "javascript:alert(1)" },
          a.cookie,
        )
      ).status,
      400,
    );
    await stop();
    await start();
    const login = await req("/login", "POST", {
      email: "alice@example.test",
      password: "password123",
    });
    assert.equal(login.status, 200);
    const updated = (await req("/jobs", "GET", undefined, login.cookie))
      .data[0];
    assert.equal(updated.status, "Interview");
    assert.equal(updated.interview_at, "2027-01-03T10:30");
    assert.deepEqual(
      updated.history.map((e) => e.status),
      ["Interview", "Applied"],
    );
    assert.equal(
      (await req("/jobs/" + added.data.id, "DELETE", undefined, login.cookie))
        .status,
      200,
    );
    assert.equal(
      (await req("/jobs", "GET", undefined, login.cookie)).data.length,
      0,
    );
    assert.equal(
      (await req("/logout", "POST", undefined, login.cookie)).status,
      200,
    );
    assert.equal(
      (await req("/me", "GET", undefined, login.cookie)).status,
      401,
    );
  } finally {
    await stop();
    await rm(dir, { recursive: true, force: true });
  }
});

test("upgrade retains existing SQLite applications and adds baseline timeline", async () => {
  const dir = await mkdtemp(join(tmpdir(), "jobtrack-old-"));
  const file = join(dir, "legacy.sqlite");
  const db = new DatabaseSync(file);
  const salt = "test-salt";
  db.exec(
    "CREATE TABLE users(id INTEGER PRIMARY KEY,email TEXT UNIQUE NOT NULL,name TEXT NOT NULL,password TEXT NOT NULL); CREATE TABLE jobs(id INTEGER PRIMARY KEY,user_id INTEGER NOT NULL,company TEXT NOT NULL,role TEXT NOT NULL,status TEXT NOT NULL,applied TEXT NOT NULL,followup TEXT NOT NULL,notes TEXT NOT NULL,link TEXT NOT NULL,created INTEGER NOT NULL)",
  );
  db.prepare("INSERT INTO users VALUES(?,?,?,?)").run(
    1,
    "legacy@example.test",
    "Legacy User",
    salt + ":" + scryptSync("legacyPassword", salt, 64).toString("hex"),
  );
  db.prepare("INSERT INTO jobs VALUES(?,?,?,?,?,?,?,?,?,?)").run(
    1,
    1,
    "Existing Co",
    "Developer",
    "Interview",
    "2026-12-29",
    "",
    "Existing notes",
    "",
    12345,
  );
  db.close();
  const server = spawn(process.execPath, ["server.mjs"], {
    env: { ...process.env, PORT: "34149", DB_PATH: file },
    stdio: "pipe",
  });
  try {
    await new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(Error("Server did not start")), 6000);
      server.stdout.on("data", (d) => {
        if (d.toString().includes("JobTrack running")) {
          clearTimeout(t);
          resolve();
        }
      });
      server.on("exit", (c) => {
        clearTimeout(t);
        reject(Error("Server exited " + c));
      });
    });
    const base = "http://127.0.0.1:34149/api";
    const login = await fetch(base + "/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "legacy@example.test",
        password: "legacyPassword",
      }),
    });
    assert.equal(login.status, 200);
    const r = await fetch(base + "/jobs", {
      headers: { cookie: login.headers.get("set-cookie").split(";")[0] },
    });
    const [job] = await r.json();
    assert.equal(job.company, "Existing Co");
    assert.equal(job.notes, "Existing notes");
    assert.equal(job.status, "Interview");
    assert.equal(job.interview_at, "");
    assert.equal(job.history[0].kind, "Existing status");
  } finally {
    await new Promise((r) => {
      if (server.exitCode !== null) return r();
      server.once("exit", r);
      server.kill();
    });
    await rm(dir, { recursive: true, force: true });
  }
});
