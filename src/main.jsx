import Discovery from "./Discovery.jsx";
import React, { useState, useEffect } from "react";
import { createRoot } from "react-dom/client";
import "./style.css";
const statuses = ["Saved", "Applied", "Interview", "Offer", "Rejected"];
const empty = {
  company: "",
  role: "",
  status: "Applied",
  applied: "",
  followup: "",
  notes: "",
  link: "",
  interview_at: "",
};
async function api(url, method = "GET", body) {
  const res = await fetch("/api" + url, {
    method,
    headers: body ? { "Content-Type": "application/json" } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json();
  if (!res.ok) throw Error(data.error || "Request failed");
  return data;
}
// Confirmation links can include tokens. This app authenticates through HttpOnly cookies.
if (/(access_token|refresh_token)=/.test(location.hash)) history.replaceState(null,"",location.pathname);
function App() {
  const [user, setUser] = useState(null),
    [loading, setLoading] = useState(true),
    [mode, setMode] = useState("login"),
    [auth, setAuth] = useState({ name: "", email: "", password: "" }),
    [jobs, setJobs] = useState([]),
    [form, setForm] = useState(null),
    [filter, setFilter] = useState("All"),
    [q, setQ] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [history, setHistory] = useState(null);
  async function refresh() {
    try {
      setJobs(await api("/jobs"));
    } catch (e) {
      setError(e.message);
    }
  }
  useEffect(() => {
    api("/me")
      .then(setUser)
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);
  useEffect(() => {
    if (user) refresh();
  }, [user]);
  async function authenticate(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const result = await api("/" + mode, "POST", auth);
      if (result.confirmationRequired) {
        setMode("login");
        setError(result.message);
        return;
      }
      setUser(result);
      setAuth({ name: "", email: "", password: "" });
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  async function save(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api(
        "/jobs" + (form.id ? "/" + form.id : ""),
        form.id ? "PATCH" : "POST",
        form,
      );
      setForm(null);
      await refresh();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  async function remove(job) {
    if (!confirm("Delete this application?")) return;
    try {
      await api("/jobs/" + job.id, "DELETE");
      await refresh();
    } catch (e) {
      setError(e.message);
    }
  }
  async function logout() {
    try {
      await api("/logout", "POST");
      setUser(null);
      setJobs([]);
      setForm(null);
      setError("");
    } catch (e) {
      setError(e.message);
    }
  }
  const shown = jobs.filter(
    (j) =>
      (filter === "All" || j.status === filter) &&
      [j.company, j.role, j.notes]
        .join(" ")
        .toLowerCase()
        .includes(q.toLowerCase()),
  );
  const date = new Date();
  const today = [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("-");
  const active = jobs.filter((j) => !["Offer", "Rejected"].includes(j.status));
  const due = active.filter((j) => j.followup && j.followup <= today);
  const upcoming = active
    .filter((j) => j.followup && j.followup > today)
    .sort((a, b) => a.followup.localeCompare(b.followup));
  const interviews = active
    .filter((j) => j.interview_at)
    .sort((a, b) => a.interview_at.localeCompare(b.interview_at));
  const counts = Object.fromEntries(
    statuses.map((s) => [s, jobs.filter((j) => j.status === s).length]),
  );
  const selectedJob = jobs.find((j) => j.id === history);
  const formatDate = (d) =>
    d
      ? new Date(d + "T00:00:00").toLocaleDateString(undefined, {
          month: "short",
          day: "numeric",
          year: "numeric",
        })
      : "—";
  const formatTime = (d) =>
    d
      ? new Date(d).toLocaleString(undefined, {
          month: "short",
          day: "numeric",
          hour: "numeric",
          minute: "2-digit",
        })
      : "—";
  const edit = (j) => {
    setForm({ ...j });
    setError("");
  };
  const add = () => {
    setForm({ ...empty, applied: today });
    setError("");
  };
  const go = (id) =>
    document
      .getElementById(id)
      ?.scrollIntoView({ behavior: "smooth", block: "start" });
  if (loading) return <div className="center">Loading JobTrack…</div>;
  if (!user)
    return (
      <div className="auth">
        <section className="auth-visual">
          <div className="brand">✳ JobTrack</div>
          <div>
            <p className="overline">YOUR CAREER, ORGANIZED</p>
            <h1>Make your next move count.</h1>
            <p>
              Keep every application, interview and follow-up in one clear
              workspace.
            </p>
            <div className="mock">
              <span>Career pipeline</span>
              <strong>Know where you stand.</strong>
              <div className="bars">
                <b></b>
                <b></b>
                <b></b>
              </div>
            </div>
          </div>
          <small>Built for students &amp; job seekers</small>
        </section>
        <section className="auth-form">
          <h2>{mode === "login" ? "Welcome back" : "Create your account"}</h2>
          <p>
            {mode === "login"
              ? "Sign in to your personal workspace."
              : "Start tracking your job search today."}
          </p>
          <form onSubmit={authenticate}>
            {mode === "register" && (
              <label>
                Full name
                <input
                  required
                  value={auth.name}
                  onChange={(e) => setAuth({ ...auth, name: e.target.value })}
                />
              </label>
            )}
            <label>
              Email
              <input
                type="email"
                required
                value={auth.email}
                onChange={(e) => setAuth({ ...auth, email: e.target.value })}
              />
            </label>
            <label>
              Password
              <input
                required
                type="password"
                minLength={mode === "register" ? 8 : 1}
                value={auth.password}
                onChange={(e) => setAuth({ ...auth, password: e.target.value })}
              />
            </label>
            {error && (
              <p role="alert" className="error">
                {error}
              </p>
            )}
            <button className="primary" disabled={busy}>
              {busy
                ? "Please wait…"
                : mode === "login"
                  ? "Sign in"
                  : "Create account"}
            </button>
          </form>
          <p>
            <button
              className="link"
              onClick={() => {
                setMode(mode === "login" ? "register" : "login");
                setError("");
              }}
            >
              {mode === "login"
                ? "New here? Create an account"
                : "Already registered? Sign in"}
            </button>
          </p>
        </section>
      </div>
    );
  return (
    <div className="layout">
      <aside>
        <div className="brand">
          ✳ JobTrack<span>PRO</span>
        </div>
        <div className="nav-label">WORKSPACE</div>
        <button
          className="nav active"
          onClick={() => {
            setFilter("All");
            setQ("");
            go("top");
          }}
        >
          ▦ Overview
        </button>
        <button className="nav" onClick={() => go("applications")}>
          ▤ Applications
        </button>
        <button className="nav" onClick={() => go("schedule")}>
          ◷ Interview schedule
        </button>
        <button className="nav" onClick={() => go("schedule")}>
          ☷ Follow-ups{" "}
          {due.length > 0 && <b className="nav-count">{due.length}</b>}
        </button>
        <button className="nav" onClick={add}>
          ＋ New application
        </button>
        <div className="aside-bottom">
          <div className="avatar">{user.name[0].toUpperCase()}</div>
          <div>
            <strong>{user.name}</strong>
            <small>Personal workspace</small>
          </div>
          <button className="nav" onClick={logout}>
            Sign out
          </button>
        </div>
      </aside>
      <main id="top">
        <div className="topline">
          <div>
            Career workspace <span>/ Overview</span>
          </div>
          <div className="today">
            {date.toLocaleDateString(undefined, {
              weekday: "short",
              month: "short",
              day: "numeric",
              year: "numeric",
            })}
          </div>
        </div>
        <header className="hero">
          <div>
            <div className="overline">YOUR NEXT OPPORTUNITY STARTS HERE</div>
            <h1>Hey, {user.name.split(" ")[0]}.</h1>
            <p>Stay organized. Take the next step.</p>
            <div className="hero-note">
              <span>{active.length} active opportunities</span> ·{" "}
              <span>{due.length} follow-ups due</span>
            </div>
          </div>
          <button className="primary add" onClick={add}>
            ＋ Add application
          </button>
        </header>
        <Discovery key={user.id} user={user} jobs={jobs} api={api} refresh={refresh} />
        <div className="metrics">
          {[
            ["Total applications", jobs.length, "✦", "all"],
            ["Applied", counts.Applied, "↗", "applied"],
            ["Interviews", counts.Interview, "◉", "interview"],
            ["Offers", counts.Offer, "✓", "offer"],
          ].map(([label, n, icon, cls]) => (
            <button
              className="metric"
              key={label}
              onClick={() => {
                setFilter(
                  cls === "all"
                    ? "All"
                    : cls === "interview"
                      ? "Interview"
                      : cls === "offer"
                        ? "Offer"
                        : "Applied",
                );
                go("applications");
              }}
            >
              <span>{label}</span>
              <strong>{n}</strong>
              <i className={cls}>{icon}</i>
            </button>
          ))}
        </div>
        <div className="dashboard-grid">
          <section className="panel pipeline">
            <div className="panel-head">
              <div>
                <h2>Application pipeline</h2>
                <p>Live breakdown of your job search.</p>
              </div>
              <span className="panel-tag">{jobs.length} total</span>
            </div>
            <div
              className="pipeline-track"
              aria-label="Application status distribution"
            >
              {jobs.length ? (
                statuses.map(
                  (s) =>
                    counts[s] > 0 && (
                      <div
                        key={s}
                        className={"segment " + s.toLowerCase()}
                        style={{ flex: counts[s] }}
                        title={s + ": " + counts[s]}
                      ></div>
                    ),
                )
              ) : (
                <div className="segment blank" style={{ flex: 1 }} />
              )}
            </div>
            <div className="pipeline-legend">
              {statuses.map((s) => (
                <button
                  key={s}
                  onClick={() => {
                    setFilter(s);
                    go("applications");
                  }}
                >
                  <span className={"dot " + s.toLowerCase()}></span>
                  <span>{s}</span>
                  <strong>{counts[s]}</strong>
                </button>
              ))}
            </div>
            <p className="insight">
              {jobs.length
                ? counts.Interview +
                  counts.Offer +
                  " applications have reached interview or offer status."
                : "Add an application to see your progress."}
            </p>
          </section>
          <section className="panel reminders" id="schedule">
            <div className="panel-head">
              <div>
                <h2>Upcoming agenda</h2>
                <p>Interviews and follow-ups at a glance.</p>
              </div>
              <span className={"panel-tag " + (due.length ? "urgent" : "")}>
                {due.length} due
              </span>
            </div>
            <div className="agenda">
              <h3>Interview schedule</h3>
              {interviews.length ? (
                interviews.slice(0, 6).map((j) => (
                  <button
                    className="agenda-row"
                    key={j.id}
                    onClick={() => edit(j)}
                  >
                    <span className="agenda-icon interview">◷</span>
                    <span>
                      <strong>{j.company}</strong>
                      <small>
                        {j.role} · {formatTime(j.interview_at)}
                      </small>
                    </span>
                    <span className="agenda-label">
                      {new Date(j.interview_at) < date ? "Past" : "Upcoming"}
                    </span>
                  </button>
                ))
              ) : (
                <p className="muted">
                  No interviews scheduled. Edit an application to add one.
                </p>
              )}
              <h3>Follow-up reminders</h3>
              {[
                ...due.sort((a, b) => a.followup.localeCompare(b.followup)),
                ...upcoming,
              ].length ? (
                [...due, ...upcoming].slice(0, 8).map((j) => (
                  <button
                    className="agenda-row"
                    key={j.id}
                    onClick={() => edit(j)}
                  >
                    <span
                      className={
                        "agenda-icon " +
                        (j.followup <= today ? "overdue" : "followup")
                      }
                    >
                      ☷
                    </span>
                    <span>
                      <strong>{j.company}</strong>
                      <small>{formatDate(j.followup)}</small>
                    </span>
                    <span
                      className={
                        "agenda-label " + (j.followup <= today ? "late" : "")
                      }
                    >
                      {j.followup < today
                        ? "Overdue"
                        : j.followup === today
                          ? "Today"
                          : "Upcoming"}
                    </span>
                  </button>
                ))
              ) : (
                <p className="muted">No follow-ups planned yet.</p>
              )}
            </div>
          </section>
        </div>
        <section className="panel applications" id="applications">
          <div className="panel-head">
            <div>
              <h2>
                Applications <span className="panel-tag">{shown.length}</span>
              </h2>
              <p>Manage your opportunities and track their history.</p>
            </div>
            <input
              aria-label="Search applications"
              placeholder="Search company or role"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          </div>
          <div className="filters">
            {["All", ...statuses].map((s) => (
              <button
                key={s}
                className={filter === s ? "selected" : ""}
                onClick={() => setFilter(s)}
              >
                {s} <small>{s === "All" ? jobs.length : counts[s]}</small>
              </button>
            ))}
          </div>
          {error && !form && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
          {shown.length === 0 ? (
            <div className="empty">
              <div>▣</div>
              <h3>
                {jobs.length
                  ? "No matching applications"
                  : "Start your career pipeline"}
              </h3>
              <p>
                {jobs.length
                  ? "Try a different search or filter."
                  : "Add a company, role and status to get started."}
              </p>
              {!jobs.length && (
                <button className="primary" onClick={add}>
                  Add your first application
                </button>
              )}
            </div>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Company &amp; role</th>
                    <th>Status</th>
                    <th>Applied</th>
                    <th>Follow-up</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((j) => (
                    <tr key={j.id}>
                      <td>
                        <button
                          className="company company-button"
                          onClick={() => setHistory(j.id)}
                        >
                          <div className="logo">
                            {j.company.slice(0, 2).toUpperCase()}
                          </div>
                          <div>
                            <strong>{j.company}</strong>
                            <small>{j.role}</small>
                          </div>
                        </button>
                      </td>
                      <td>
                        <span className={"badge " + j.status.toLowerCase()}>
                          {j.status}
                        </span>
                      </td>
                      <td>{formatDate(j.applied)}</td>
                      <td>
                        <span
                          className={
                            due.some((d) => d.id === j.id) ? "late" : ""
                          }
                        >
                          {formatDate(j.followup)}
                        </span>
                      </td>
                      <td>
                        <button
                          className="link"
                          onClick={() => setHistory(j.id)}
                        >
                          Timeline
                        </button>{" "}
                        <button className="link" onClick={() => edit(j)}>
                          Edit
                        </button>{" "}
                        <button className="danger" onClick={() => remove(j)}>
                          Delete
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </main>
      {form && (
        <div className="overlay" role="presentation">
          <section
            role="dialog"
            aria-modal="true"
            aria-label="Application details"
            className="modal"
          >
            <div className="panel-head">
              <h2>{form.id ? "Edit application" : "New application"}</h2>
              <button
                className="link"
                onClick={() => {
                  setForm(null);
                  setError("");
                }}
              >
                Close ×
              </button>
            </div>
            <form onSubmit={save}>
              <div className="grid">
                {[
                  ["Company", "company", "text"],
                  ["Role", "role", "text"],
                  ["Applied date", "applied", "date"],
                  ["Follow-up date", "followup", "date"],
                ].map(([label, k, type]) => (
                  <label key={k}>
                    {label}
                    <input
                      type={type}
                      required={k === "company" || k === "role"}
                      value={form[k]}
                      onChange={(e) =>
                        setForm({ ...form, [k]: e.target.value })
                      }
                    />
                  </label>
                ))}
              </div>
              <label>
                Status
                <select
                  value={form.status}
                  onChange={(e) => setForm({ ...form, status: e.target.value })}
                >
                  {statuses.map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
              </label>
              <label>
                Interview date &amp; time
                <input
                  type="datetime-local"
                  value={form.interview_at || ""}
                  onChange={(e) =>
                    setForm({ ...form, interview_at: e.target.value })
                  }
                />
              </label>
              <label>
                Job link
                <input
                  type="url"
                  value={form.link}
                  onChange={(e) => setForm({ ...form, link: e.target.value })}
                />
              </label>
              <label>
                Notes
                <textarea
                  rows="3"
                  value={form.notes}
                  onChange={(e) => setForm({ ...form, notes: e.target.value })}
                />
              </label>
              {error && (
                <p className="error" role="alert">
                  {error}
                </p>
              )}
              <button className="primary" disabled={busy}>
                {busy ? "Saving…" : "Save application"}
              </button>
            </form>
          </section>
        </div>
      )}
      {selectedJob && !form && (
        <div className="overlay">
          <section
            role="dialog"
            aria-modal="true"
            aria-label="Application timeline"
            className="modal"
          >
            <div className="panel-head">
              <div>
                <h2>{selectedJob.company}</h2>
                <p>{selectedJob.role}</p>
              </div>
              <button className="link" onClick={() => setHistory(null)}>
                Close ×
              </button>
            </div>
            <div className="detail-meta">
              <span className={"badge " + selectedJob.status.toLowerCase()}>
                {selectedJob.status}
              </span>
              <span>Applied {formatDate(selectedJob.applied)}</span>
            </div>
            <h3>Progress timeline</h3>
            <div className="timeline">
              {[...(selectedJob.history || [])]
                .sort((a, b) => b.at - a.at)
                .map((item, i) => (
                  <div className="timeline-entry" key={i}>
                    <span className={"dot " + item.status.toLowerCase()}></span>
                    <div>
                      <strong>{item.status}</strong>
                      <small>
                        {item.kind} · {new Date(item.at).toLocaleString()}
                      </small>
                    </div>
                  </div>
                ))}
            </div>
            <h3>Notes</h3>
            <p className="detail-notes">
              {selectedJob.notes || "No notes added."}
            </p>
            {selectedJob.link && (
              <p>
                <a href={selectedJob.link} target="_blank" rel="noreferrer">
                  Open original job listing
                </a>
              </p>
            )}
            <button className="primary" onClick={() => edit(selectedJob)}>
              Edit application
            </button>
          </section>
        </div>
      )}
    </div>
  );
}
createRoot(document.getElementById("root")).render(<App />);
