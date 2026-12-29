const boards = {
  sarvam: "Sarvam",
  atlan: "Atlan",
  notion: "Notion",
  linear: "Linear",
  posthog: "PostHog",
  supabase: "Supabase",
  replit: "Replit",
  zapier: "Zapier",
};
export function normalize(board, j) {
  if (!j.isListed || !j.title || !j.descriptionPlain || !j.applyUrl) return;
  const prefix = "https://jobs.ashbyhq.com/" + board.toLowerCase() + "/";
  if (
    !j.applyUrl.toLowerCase().startsWith(prefix) ||
    !j.jobUrl?.toLowerCase().startsWith(prefix) ||
    j.applyUrl.length > 500
  )
    return;
  return {
    board,
    company: boards[board],
    role: j.title,
    location: [
      j.location,
      ...(j.secondaryLocations || []).map((x) => x.location),
    ]
      .filter(Boolean)
      .join(" · "),
    remote: !!j.isRemote,
    type: j.workplaceType,
    posted: j.publishedAt,
    link: j.applyUrl,
    listing: j.jobUrl,
    text: j.descriptionPlain.slice(0, 18000),
  };
}
let cache, pending;
export async function discover() {
  if (cache && Date.now() - cache.time < 900000) return cache;
  if (pending) return pending;
  pending = Promise.allSettled(
    Object.keys(boards).map(async (board) => {
      const response = await fetch(
        "https://api.ashbyhq.com/posting-api/job-board/" + board,
        { signal: AbortSignal.timeout(12000), redirect: "error" },
      );
      if (!response.ok) throw Error("Feed unavailable");
      return (await response.json()).jobs
        .map((j) => normalize(board, j))
        .filter(Boolean);
    }),
  )
    .then((results) => {
      const failed = Object.keys(boards).filter(
        (b, i) => results[i].status === "rejected",
      );
      if (failed.length === results.length)
        throw Error("All feeds unavailable");
      const jobs = results.flatMap((x) => x.value || []);
      return (cache = {
        time: Date.now(),
        failed,
        jobs: [...new Map(jobs.map((j) => [j.link, j])).values()],
      });
    })
    .finally(() => {
      pending = null;
    });
  return pending;
}
export async function listings(req, res) {
  res.set("Cache-Control", "private, no-store");
  try {
    res.json(await discover());
  } catch {
    res
      .status(503)
      .json({
        error:
          "Job feeds unreachable. Your inbox is unchanged. Try again later.",
      });
  }
}
