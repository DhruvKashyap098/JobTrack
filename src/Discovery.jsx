import { useBackground } from "./Background.jsx";
import { readResume } from "./resume.mjs";
import React, { useState, useEffect, useMemo, useRef } from "react";
import {
  extract,
  parse,
  fit,
  matches,
  canonical,
  merge,
  plan,
  tailor,
} from "./match.mjs";
import "./discovery.css";
const initial = {
  skills: "",
  role: "",
  location: "",
  remote: false,
  years: "",
  threshold: 40,
};
function load(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem(key)) || fallback;
  } catch {
    return fallback;
  }
}
const label = (xs) =>
  xs.map((x) => x.skill + (x.weight === 2 ? " ×2" : "")).join(", ") ||
  "None detected";
function Review({ job, resume, close }) {
  const { draft, evidence } = tailor(resume, job);
  const [copy, setCopy] = useState(draft);
  const [checked, setChecked] = useState(false);
  function download() {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(
      new Blob([copy], { type: "text/plain;charset=utf-8" }),
    );
    a.download =
      (job.company + "-" + job.role).replace(/[^\w-]/g, "_") + "-resume.txt";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  return (
    <div className="jt-review">
      <h3>Résumé review · {job.company}</h3>
      <p>
        Rule-based draft. Check eligibility and the employer’s rules on assisted
        writing before using it. A keyword alone does not prove experience.
      </p>
      <strong>Found in your source and profile</strong>
      <p>{evidence.join(", ") || "No overlap yet"}</p>
      <strong>Profile matches without résumé evidence</strong>
      <p>
        {job.have
          .filter((x) => !evidence.includes(x.skill))
          .map((x) => x.skill)
          .join(", ") || "None"}
      </p>
      <strong>Requirements to verify manually</strong>
      {job.requirements.length ? (
        <ul>
          {job.requirements.map((l, i) => (
            <li key={i}>{l}</li>
          ))}
        </ul>
      ) : (
        <p>Check the full description for qualifications.</p>
      )}
      <p>
        Start with the strongest evidence for this role. Move a relevant project
        above unrelated work and use the employer’s terminology only where
        accurate.{" "}
        {evidence.length
          ? "For " +
            evidence[0] +
            ", consider “Used " +
            evidence[0] +
            " to [actual task], resulting in [verified outcome].”"
          : ""}{" "}
        Keep only work you can substantiate. Verify dates, location and work
        authorization separately.
      </p>
      <details>
        <summary>Original résumé · unchanged</summary>
        <pre>{resume}</pre>
      </details>
      <label>
        Editable copy
        <textarea
          rows="12"
          value={copy}
          onChange={(e) => {
            setCopy(e.target.value);
            setChecked(false);
          }}
        />
      </label>
      <label>
        <input
          type="checkbox"
          checked={checked}
          onChange={(e) => setChecked(e.target.checked)}
        />{" "}
        I checked accuracy and employer rules.
      </label>
      <button disabled={!checked || !copy.trim()} onClick={download}>
        Download reviewed .txt
      </button>
      <button onClick={close}>Close draft</button>
    </div>
  );
}
export default function Discovery({ user, api, jobs, refresh }) {
  const key = "jobtrack:v3:" + user.id + ":" + user.email;
  const [profile, setProfile] = useState(() => load(key + ":profile", initial)),
    [edit, setEdit] = useState(profile),
    [resume, setResume] = useState(""),
    [inbox, setInbox] = useState(() => load(key + ":inbox", {})),
    [feed, setFeed] = useState(null),
    [tab, setTab] = useState("Unread"),
    [open, setOpen] = useState(!profile.skills),
    [settings, setSettings] = useState(!profile.skills),
    [warning, warn] = useState(""),
    [notice, say] = useState(""),
    [busy, setBusy] = useState(false),
    [limit, more] = useState(8),
    [writing, write] = useState(""),
    [error, setError] = useState(""),
    [saving, save] = useState(false);
  const picker = useRef(null);
  const [reading, setReading] = useState(false),
    [fileName, setFileName] = useState(""),
    [problem, setProblem] = useState("");
  async function importResume(e) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || reading) return;
    if (
      resume.trim() &&
      !confirm(
        "Replace the text in this editor and close the current draft? Your original file is unchanged.",
      )
    )
      return;
    setOpen(true);
    setSettings(true);
    setReading(true);
    setProblem("");
    say("");
    try {
      const text = await readResume(file);
      const detected = extract(text);
      setResume(text);
      setFileName(file.name);
      write("");
      setEdit((old) => ({
        ...old,
        skills: parse([...parse(old.skills), ...detected].join(",")).join(", "),
      }));
      say(
        detected.length
          ? "Review the suggested skills before saving."
          : "No known skills detected. Add your skills manually.",
      );
    } catch (error) {
      setProblem(error.message);
    } finally {
      setReading(false);
    }
  }
  const { panel, sync } = useBackground({
    user,
    api,
    profile,
    setProfile,
    setEdit,
    setInbox,
  });
  const lock = useRef(false);
  useEffect(() => {
    try {
      localStorage.setItem(key + ":profile", JSON.stringify(profile));
      localStorage.setItem(key + ":inbox", JSON.stringify(inbox));
    } catch {
      warn("Browser storage unavailable. Changes may be lost on reload.");
    }
  }, [profile, inbox]);
  async function check() {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      setFeed(await api("/discovery"));
    } catch (e) {
      setError(e.message);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  useEffect(() => {
    if (!profile.skills) return;
    check();
    const t = setInterval(check, 30 * 60 * 1000);
    return () => clearInterval(t);
  }, [profile]);
  const ranked = useMemo(() => {
    const skills = parse(profile.skills);
    return (feed?.jobs || [])
      .map((j) => ({ ...j, ...fit(j, skills) }))
      .sort(
        (a, b) =>
          b.score - a.score || Date.parse(b.posted) - Date.parse(a.posted),
      );
  }, [feed, profile]);
  const live = new Map(ranked.map((j) => [canonical(j.link), j]));
  const tracked = new Map(jobs.map((j) => [canonical(j.link), j.status]));
  useEffect(() => {
    if (feed && profile.skills)
      setInbox((old) => merge(old, ranked, profile, jobs));
  }, [ranked, jobs]);
  function mark(j, state) {
    sync(j, state);
    const k = canonical(j.link);
    setInbox((old) => ({
      ...old,
      [k]: {
        ...old[k],
        link: j.link,
        company: j.company,
        role: j.role,
        location: j.location,
        board: j.board,
        listing: j.listing,
        state,
        time: Date.now(),
      },
    }));
  }
  function stateOf(j) {
    const k = canonical(j.link);
    return tracked.has(k) && tracked.get(k) !== "Saved"
      ? "Tracked"
      : inbox[k]?.state || "New";
  }
  const entries = Object.values(inbox)
    .map((x) => live.get(canonical(x.link)) || x)
    .sort((a, b) => (b.score || 0) - (a.score || 0));
  const count = (t) => entries.filter((j) => stateOf(j) === t).length;
  const filtered = ranked.filter(
    (j) => matches(j, profile) && stateOf(j) !== "Dismissed",
  );
  const byLocation = ranked.filter((j) =>
    matches(j, { ...profile, role: "", years: "", remote: false }),
  );
  const byTitle = byLocation.filter((j) =>
    matches(j, { ...profile, years: "", remote: false }),
  );
  const eligible = filtered.filter(
    (j) => j.have.length && j.score >= profile.threshold,
  );
  const results =
    tab === "Search" ? filtered : entries.filter((j) => stateOf(j) === tab);
  function change(k, v) {
    setEdit((old) => ({ ...old, [k]: v }));
  }
  async function applied(j) {
    if (
      saving ||
      !confirm(
        "Have you actually submitted your application for " +
          j.role +
          " at " +
          j.company +
          "? OK records it as Applied today. Nothing is sent.",
      )
    )
      return;
    save(true);
    say("");
    try {
      const record = async () => {
        const date = new Date();
        date.setMinutes(date.getMinutes() - date.getTimezoneOffset());
        const op = plan(j, await api("/jobs"), date.toISOString().slice(0, 10));
        if (op) await api(op.path, op.method, op.body);
        mark(j, "Tracked");
        await refresh();
        say(
          op
            ? "Recorded in Applications · " + j.company
            : "Already tracked. Status preserved.",
        );
      };
      if (navigator.locks)
        await navigator.locks.request(key + ":apply", record);
      else await record();
    } catch (e) {
      say(
        "Could not verify the update. Check Applications before retrying. " +
          e.message,
      );
    } finally {
      save(false);
    }
  }
  return (
    <section className="jt" id="discover">
      <div className="jt-row">
        <div>
          <b className="jt-tag">JOB DISCOVERY</b>
          <h2>
            Match inbox <span aria-live="polite">{count("Unread")} new</span>
          </h2>
        </div>
        <div className="jt-actions">
          <input
            hidden
            ref={picker}
            type="file"
            aria-label="Choose résumé file"
            accept=".pdf,.txt,.docx"
            onChange={importResume}
          />
          <button
            className="jt-primary"
            disabled={reading}
            onClick={() => picker.current.click()}
          >
            {reading ? "Reading…" : "Upload résumé"}
          </button>
          <button aria-expanded={open} onClick={() => setOpen(!open)}>
            {open ? "Collapse" : "View matches"}
          </button>
        </div>
      </div>
      <p role="status">
        {fileName && <strong>{fileName} · </strong>}PDF, DOCX or TXT · up to 5
        MB · read on this device only
      </p>
      {problem && (
        <p role="alert" style={{ color: "#9b2424" }}>
          {problem}
        </p>
      )}
      {open && (
        <>
          <div className="jt-row">
            <button onClick={() => setSettings(!settings)}>
              {settings ? "Hide profile" : "Edit skills & filters"}
            </button>
            <button disabled={busy || !profile.skills} onClick={check}>
              {busy ? "Checking…" : "Refresh jobs"}
            </button>
          </div>
          {settings && (
            <form
              className="jt-profile"
              onSubmit={(e) => {
                e.preventDefault();
                if (Number(edit.threshold) > 100 || Number(edit.years) > 60) {
                  say("Threshold must be 0–100 and years 0–60.");
                  return;
                }
                if (!parse(edit.skills).length) {
                  say("Enter at least one skill.");
                  return;
                }
                setProfile({
                  ...edit,
                  threshold: Number(edit.threshold),
                  skills: parse(edit.skills).join(", "),
                });
                setSettings(false);
                setTab("Unread");
                more(8);
                say("");
              }}
            >
              <label>
                Review imported text or paste your résumé
                <textarea
                  rows="4"
                  maxLength="70000"
                  disabled={reading}
                  value={resume}
                  placeholder="Paste plain text here. It stays in memory until you reload or sign out."
                  onChange={(e) => {
                    setProblem("");
                    setResume(e.target.value);
                    write("");
                  }}
                />
              </label>
              <button
                type="button"
                disabled={!resume.trim()}
                onClick={() =>
                  change(
                    "skills",
                    parse(edit.skills + "," + extract(resume).join(",")).join(
                      ", ",
                    ),
                  )
                }
              >
                Suggest skills from text
              </button>
              <label>
                Confirm your skills · comma separated, up to 60
                <input
                  required
                  maxLength="1200"
                  placeholder="Python, SQL, React"
                  value={edit.skills}
                  onChange={(e) => change("skills", e.target.value)}
                />
              </label>
              <p>
                Separate alternatives with commas. Software Developer includes
                engineering, frontend and backend titles. Fresher includes
                internships and graduate roles. Pan India includes common city
                names. Zero years excludes obvious senior titles. Check
                requirements yourself.
              </p>
              <div className="jt-grid">
                {[
                  ["role", "Role keywords", "Developer, fresher"],
                  ["location", "Location", "India"],
                  ["years", "Years of experience", "Any"],
                  ["threshold", "Alert threshold (%)", "40"],
                ].map(([k, name, hint], i) => (
                  <label key={k}>
                    {name}
                    <input
                      type="text"
                      inputMode={i > 1 ? "numeric" : undefined}
                      pattern={i > 1 ? "[0-9]{1,3}" : undefined}
                      maxLength={i > 1 ? 3 : 120}
                      min="0"
                      max={i === 2 ? 60 : 100}
                      required={i === 3}
                      placeholder={hint}
                      value={edit[k]}
                      onChange={(e) => {
                        if (i < 2 || /^\d{0,3}$/.test(e.target.value))
                          change(k, e.target.value);
                      }}
                    />
                  </label>
                ))}
              </div>
              <label>
                <input
                  type="checkbox"
                  checked={edit.remote}
                  onChange={(e) => change("remote", e.target.checked)}
                />{" "}
                Remote only
              </label>
              <p>
                Skills, filters and inbox stay on this device unless you enable
                daily search below. Avoid shared browsers. Résumé text and
                drafts are temporary. Saving filters keeps earlier alerts.
                Clearing this device does not disable cloud search.
              </p>
              <button disabled={reading} className="jt-primary">
                Save profile & find jobs
              </button>
              <button
                disabled={reading}
                type="button"
                onClick={() => {
                  if (
                    confirm(
                      "Clear this browser’s profile, résumé and inbox? Tracked applications are preserved.",
                    )
                  ) {
                    setProfile(initial);
                    setEdit(initial);
                    setTab("Unread");
                    setInbox({});
                    setResume("");
                    setFileName("");
                    setProblem("");
                    setFeed(null);
                    write("");
                    say("");
                  }
                }}
              >
                Clear local profile
              </button>
            </form>
          )}
          {panel}
          <details>
            <summary>Where do matches come from?</summary>
            <p>
              Sarvam, Atlan, Notion, Linear, PostHog, Supabase, Replit and
              Zapier. Remote eligibility depends on employer location rules.
              Read the posting before applying. Scores estimate keyword
              coverage, not hiring probability.
            </p>
          </details>
          <p>
            Eight Ashby boards · checks every 30 minutes while signed in and
            open, then on return. Feeds cached for 15 minutes.{" "}
            {feed && "Fetched " + new Date(feed.time).toLocaleString()}
          </p>
          {feed?.failed.length > 0 && (
            <p>Unavailable boards: {feed.failed.join(", ")}</p>
          )}
          <div role="status">
            {warning} {error} {notice}
          </div>
          {profile.skills && (
            <>
              <div className="jt-tabs">
                {[
                  "Unread",
                  "Reviewed",
                  "Saved",
                  "Search",
                  "Dismissed",
                  "Tracked",
                ].map((t) => (
                  <button
                    key={t}
                    aria-pressed={tab === t}
                    onClick={() => {
                      setTab(t);
                      more(8);
                      write("");
                    }}
                  >
                    {t} {t === "Search" ? filtered.length : count(t)}
                  </button>
                ))}
              </div>
              <p>
                Search shows filtered listings at any score. Alerts require a
                skill overlap and ≥ {profile.threshold}% coverage. Title or
                requirement mentions weigh twice as much as other keywords.
                Years are estimates. Listings without a detected minimum stay
                visible.
              </p>
              {feed && (
                <p>
                  {ranked.length} openings from {8 - feed.failed.length}/8
                  boards · {byLocation.length} in location · {byTitle.length}{" "}
                  after role · {filtered.length} after experience, remote and
                  dismissals · {eligible.length} meet the skill threshold before
                  deduplication. Search ignores the threshold.
                </p>
              )}
              {!results.length && !busy && (
                <p>
                  {tab === "Unread"
                    ? filtered.length
                      ? "No new alerts. Check Search for all filtered listings, including lower scores."
                      : "No results for these filters. Try alternate titles or locations, or leave a filter blank."
                    : "No listings in this view."}
                </p>
              )}
              {results.slice(0, limit).map((j) => {
                const state = stateOf(j),
                  active = !!j.have;
                return (
                  <article key={j.link}>
                    <div className="jt-row">
                      <div>
                        <b className="jt-tag">
                          {j.company} · {state}
                        </b>
                        <h3>{j.role}</h3>
                      </div>
                      <strong className="jt-score">
                        {j.score != null
                          ? j.score + "% fit"
                          : active
                            ? "Unscored"
                            : "Offline"}
                      </strong>
                    </div>
                    <p>
                      {active && j.years == null && (
                        <strong>Experience unverified · </strong>
                      )}
                      {j.location} {j.type && " · " + j.type}{" "}
                      {j.years != null && " · " + j.years + "+ years estimated"}{" "}
                      {j.posted &&
                        " · Posted " + new Date(j.posted).toLocaleDateString()}
                    </p>
                    {active ? (
                      <>
                        <p>
                          <b>Skill overlap</b> · {label(j.have)}
                        </p>
                        <p>
                          <b>Missing or unverified mentions</b> ·{" "}
                          {label(j.missing)}
                        </p>
                        <details>
                          <summary>Read employer description</summary>
                          <pre>{j.text}</pre>
                        </details>
                      </>
                    ) : (
                      <p>
                        {feed && !feed.failed.includes(j.board)
                          ? "No longer listed. Verify before proceeding."
                          : "Listing details temporarily unavailable."}
                      </p>
                    )}
                    <div className="jt-actions">
                      {state !== "Dismissed" && active && (
                        <a
                          href={j.link}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={() => {
                            if (["New", "Unread"].includes(state)) {
                              mark(j, "Reviewed");
                              say(
                                "Application page opened separately. Find this role under Reviewed to confirm if you submit.",
                              );
                            }
                          }}
                        >
                          Apply on Ashby ↗
                        </a>
                      )}
                      {state !== "Tracked" && (
                        <>
                          {["Unread", "New", "Saved", "Dismissed"].includes(
                            state,
                          ) && (
                            <button onClick={() => mark(j, "Reviewed")}>
                              {state === "Dismissed" ? "Restore" : "Reviewed"}
                            </button>
                          )}
                          {state === "Reviewed" && (
                            <button onClick={() => mark(j, "Unread")}>
                              Mark unread
                            </button>
                          )}
                          {state !== "Saved" && state !== "Dismissed" && (
                            <button onClick={() => mark(j, "Saved")}>
                              Save for review
                            </button>
                          )}
                          {state !== "Dismissed" && (
                            <>
                              <button onClick={() => mark(j, "Dismissed")}>
                                Dismiss
                              </button>
                              <button
                                disabled={saving}
                                onClick={() => applied(j)}
                              >
                                I applied
                              </button>
                            </>
                          )}
                        </>
                      )}
                      {active && (
                        <button
                          onClick={() => {
                            if (!resume.trim()) {
                              setSettings(true);
                              say(
                                "Upload or paste your résumé in the profile to review this job.",
                              );
                              document
                                .getElementById("discover")
                                .scrollIntoView();
                            } else write(j.link);
                          }}
                        >
                          Tailor résumé
                        </button>
                      )}
                    </div>
                    {writing === j.link && active && (
                      <Review job={j} resume={resume} close={() => write("")} />
                    )}
                  </article>
                );
              })}
              {results.length > limit && (
                <button onClick={() => more(limit + 8)}>
                  Show more · {results.length - limit} remaining
                </button>
              )}
              <p>
                You submit directly to the employer. “I applied” updates your
                tracker only after confirmation.
              </p>
            </>
          )}
        </>
      )}
    </section>
  );
}
