import React, { useState, useEffect, useRef } from "react";
import { canonical } from "./match.mjs";
export function nextRun(now = new Date()) {
  const next = new Date(now);
  next.setUTCHours(3, 30, 0, 0);
  if (next <= now) next.setUTCDate(next.getUTCDate() + 1);
  return next.toLocaleString();
}
export function useBackground({
  user,
  api,
  profile,
  setProfile,
  setEdit,
  setInbox,
}) {
  const [cloud, setCloud] = useState(null),
    [message, setMessage] = useState(""),
    [busy, setBusy] = useState(false);
  const version = useRef(0),
    chain = useRef(Promise.resolve());
  const enabled = !!cloud?.profile;
  async function pull(restore = false) {
    const n = ++version.current;
    try {
      await chain.current;
      const data = await api("/background");
      if (n !== version.current) return;
      if (!data.available) {
        setCloud({ available: false });
        return;
      }
      if (data.owner !== user.id) throw Error();
      setCloud(data);
      setMessage("");
      if (!data.profile) return;
      const { skills, role, location, remote, years, threshold } = data.profile;
      if (restore) {
        const p = {
          skills,
          role,
          location,
          remote,
          years: years ?? "",
          threshold,
        };
        setProfile(p);
        setEdit((old) => (restore === "force" || old === profile ? p : old));
      }
      setInbox((old) => {
        const next = { ...old };
        for (const item of data.inbox)
          next[canonical(item.link)] = {
            ...item,
            time: Date.parse(item.created_at),
            synced: true,
          };
        return next;
      });
    } catch {
      if (n === version.current)
        setMessage("Cloud sync unavailable. Check your connection and retry.");
    }
  }
  useEffect(() => {
    pull(!profile.skills);
    const t = setInterval(() => pull(), 15 * 60 * 1000);
    return () => {
      version.current++;
      clearInterval(t);
    };
  }, []);
  function sync(j, state) {
    if (!enabled) return;
    version.current++;
    const { company, role, location, link, board } = j;
    chain.current = chain.current
      .then(() =>
        api("/background", "PATCH", {
          owner: user.id,
          company,
          role,
          location,
          link,
          board,
          state,
        }),
      )
      .catch(() =>
        setMessage(
          "State saved on this device only. Retry after reconnecting.",
        ),
      );
  }
  async function configure(on) {
    if (
      !confirm(
        on
          ? "Enable daily cloud matching with the saved skills and filters shown here? Match details and decisions will sync to your account. Your résumé stays on this device."
          : "Disable daily matching and delete this account’s cloud search profile and alerts? Local copies and tracker entries stay.",
      )
    )
      return;
    setBusy(true);
    version.current++;
    try {
      await chain.current;
      await api(
        "/background",
        on ? "POST" : "DELETE",
        on ? { owner: user.id, enabled: true, profile } : { owner: user.id },
      );
      await pull();
    } catch {
      setMessage(
        "Could not confirm the change. Check your saved filters and refresh sync.",
      );
    } finally {
      setBusy(false);
    }
  }
  const panel =
    cloud?.available === false ? (
      <p>
        SQLite mode · checks run while this tab is open. Daily background search
        requires cloud mode.
      </p>
    ) : (
      <div className="jt-profile">
        <b>
          Daily background search ·{" "}
          {cloud ? (enabled ? "On" : "Off") : "Checking"}
        </b>
        <p>
          Runs on Supabase with your browser closed. Matches appear here when
          you return. No email or push. Cloud alerts expire after 90 days.
        </p>
        {enabled && (
          <>
            <p>
              Next scheduled check · {nextRun()}
              <br />
              Last run ·{" "}
              {cloud.profile.last_run
                ? new Date(cloud.profile.last_run).toLocaleString() +
                  " (" +
                  cloud.profile.outcome +
                  ")"
                : "Awaiting first run"}
            </p>
            <details>
              <summary>Active cloud search</summary>
              <p>{summary(cloud.profile)}</p>
            </details>
            <button disabled={busy} onClick={() => configure(false)}>
              Disable & delete cloud alerts
            </button>
            <button disabled={busy} onClick={() => pull("force")}>
              Load cloud settings
            </button>
          </>
        )}
        {cloud && (
          <>
            <p>
              Saved on this device ·{" "}
              {profile.skills
                ? summary(profile)
                : "Save a skill profile first."}{" "}
              Save profile changes above before syncing.
            </p>
            <button
              className="jt-primary"
              disabled={busy || !profile.skills}
              onClick={() => configure(true)}
            >
              {enabled ? "Update cloud search" : "Enable daily search"}
            </button>
          </>
        )}
        <button disabled={busy} onClick={() => pull()}>
          Refresh sync
        </button>
        <div role="status">{message}</div>
      </div>
    );
  return { panel, sync };
}
function summary(p) {
  return [
    p.skills,
    p.role || "Any role",
    p.location || "Any location",
    p.remote ? "Remote" : "Any workplace",
    p.years == null || p.years === "" ? "Any experience" : p.years + " years",
    p.threshold + "% minimum",
  ].join(" · ");
}
