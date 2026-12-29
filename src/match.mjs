const dictionary =
  "Python|Java|C++|C#|Go|Rust|SQL|JavaScript|TypeScript|React|Angular|Vue|Node.js|Express|Next.js|HTML|CSS|Git|Linux|AWS|Azure|GCP|Docker|Kubernetes|Terraform|Redis|PostgreSQL|MySQL|MongoDB|Supabase|REST|GraphQL|Spring Boot|Django|Flask|FastAPI|Kafka|Spark|Snowflake|Data analysis|Machine learning|Deep learning|LLMs|NLP|PyTorch|TensorFlow|Pandas|NumPy|Excel|Power BI|Tableau|Figma|UX|Product management|Project management|Salesforce|CRM|SEO|Marketing|Sales|Recruiting|Accounting|Communication|Customer support|Analytics|Agile|CI/CD|Automation|Testing|Selenium|Android|Kotlin|Swift|Flutter|Jira|Ruby|PHP|Bash|Sales development|Business development|Data engineering|System design|React Native|Tailwind|SaaS".split(
    "|",
  );
const aliases = {
  JavaScript: ["JS"],
  "Node.js": ["nodejs", "node js"],
  PostgreSQL: ["postgres"],
  React: ["react.js", "reactjs"],
  LLMs: ["llm", "large language models"],
  Go: ["golang"],
  "Machine learning": ["ML"],
};
const escape = (s) => s.replace(/[.*+?^$()|[\]\\]/g, "\\$&");
const patterns = new Map();
export function mentions(text, skill) {
  if (!patterns.has(skill)) {
    const names = [
      skill,
      ...(Object.hasOwn(aliases, skill) ? aliases[skill] : []),
    ];
    patterns.set(
      skill,
      new RegExp(
        "(^|[^a-z0-9_])(" + names.map(escape).join("|") + ")(?![a-z0-9_])",
        skill === "Go" ? "" : "i",
      ),
    );
  }
  return patterns.get(skill).test(text);
}
export function extract(text) {
  return dictionary.filter((s) => mentions(text, s));
}
export function parse(text) {
  return [
    ...new Set(
      text
        .split(/[,\n]/)
        .map((x) => x.trim())
        .filter(Boolean)
        .map(
          (x) =>
            dictionary.find((s) =>
              [s, ...(Object.hasOwn(aliases, s) ? aliases[s] : [])].some(
                (a) => a.toLowerCase() === x.toLowerCase(),
              ),
            ) || x.toLowerCase(),
        ),
    ),
  ].slice(0, 60);
}
export function fit(job, skills) {
  const lines = job.text
    .split(/\n+|(?<=[.!?])\s+/)
    .map((x) => x.trim())
    .filter(Boolean);
  const required = lines.filter((x) =>
    /\b(required|must|minimum|proficien\w*|experience with|strong knowledge|years? of)\b/i.test(
      x,
    ),
  );
  const weights = [...new Set([...dictionary, ...skills])]
    .filter((x) => mentions(job.role + " " + job.text, x))
    .map((skill) => ({
      skill,
      weight:
        mentions(job.role, skill) || required.some((l) => mentions(l, skill))
          ? 2
          : 1,
    }));
  const have = weights.filter((x) => skills.includes(x.skill)),
    missing = weights.filter((x) => !skills.includes(x.skill));
  const sum = (a) => a.reduce((n, x) => n + x.weight, 0);
  const years = [
    ...job.text
      .split(/\n+|(?<=[.!?])\s+/)
      .filter(
        (l) =>
          /experien|working|building|developing|background/i.test(l) &&
          !/preferred|nice to have/i.test(l),
      )
      .join("\n")
      .matchAll(/\b(\d{1,2})(?:\s*[-–]\s*\d+)?\+?\s*(?:years?|yrs?)\b/gi),
  ].map((m) => Number(m[1]));
  return {
    have,
    missing,
    score: weights.length ? Math.round((100 * sum(have)) / sum(weights)) : null,
    years: years.length ? Math.min(...years) : null,
    requirements: required.slice(0, 8),
  };
}
export function matches(job, p) {
  const title = job.role.toLowerCase();
  const junior =
    /\b(fresher|graduates?|new grad|entry[- ]level|junior|intern(ship)?|trainee|apprentice|sde[- ]?1|associate)\b/i;
  const software =
    /software (developer|development|engineer)|\b(sde|swe|programmer|developer)\b|front[- ]?end|back[- ]?end|full[- ]?stack|web engineer|mobile engineer|android engineer|ios engineer/i;
  const india =
    /\b(india|bangalore|bengaluru|mumbai|bombay|gurugram|gurgaon|hyderabad|pune|noida|delhi|chennai|kolkata|ahmedabad|kochi|jaipur|chandigarh|indore|lucknow|coimbatore)\b/i;
  const roles = p.role
    .toLowerCase()
    .split(/[,/|]/)
    .map((x) => x.trim())
    .filter(Boolean);
  const locations = p.location
    .toLowerCase()
    .split(/[,/|]/)
    .map((x) => x.trim())
    .filter(Boolean);
  const roleOk =
    !roles.length ||
    roles.some((r) => {
      if (
        /^(software (developer|engineer|development)|sde|swe|developer)$/.test(
          r,
        )
      )
        return software.test(title);
      if (junior.test(r) && !software.test(r)) return junior.test(title);
      return r.split(/\s+/).every((w) => title.includes(w));
    });
  const locOk =
    !locations.length ||
    locations.some((l) =>
      /^(pan[- ]?)?india$/.test(l)
        ? india.test(job.location)
        : job.location.toLowerCase().includes(l),
    );
  const senior =
    /\b(senior|sr|principal|manager|staff|lead|director|architect|head|[2-9]|ii|iii|iv)\b/i.test(
      title,
    );
  return (
    roleOk &&
    locOk &&
    (!p.remote || job.remote) &&
    (p.years === "" ||
      ((Number(p.years) > 0 || !senior) &&
        (job.years == null || job.years <= Number(p.years))))
  );
}
export function canonical(link) {
  return (link || "")
    .split(/[?#]/)[0]
    .replace(/\/(application\/?)?$/i, "")
    .toLowerCase();
}
export function merge(inbox, jobs, p, tracked) {
  const next = { ...inbox },
    keys = new Set(tracked.map((j) => canonical(j.link)));
  for (const j of jobs) {
    const key = canonical(j.link);
    if (
      next[key] ||
      keys.has(key) ||
      !matches(j, p) ||
      !j.have.length ||
      j.score < p.threshold
    )
      continue;
    next[key] = {
      state: "Unread",
      time: Date.now(),
      role: j.role,
      company: j.company,
      link: j.link,
      location: j.location,
      listing: j.listing,
      board: j.board,
    };
  }
  return next;
}
export function plan(job, existing, date) {
  const prior = existing.find((x) => canonical(x.link) === canonical(job.link));
  if (prior && prior.status !== "Saved") return null;
  return {
    path: prior ? "/jobs/" + prior.id : "/jobs",
    method: prior ? "PATCH" : "POST",
    body: {
      company: job.company,
      role: job.role.slice(0, 100),
      notes: "Submission confirmed by applicant · Ashby",
      followup: "",
      interview_at: "",
      ...prior,
      status: "Applied",
      applied: date,
      link: job.link,
    },
  };
}
export function tailor(text, job) {
  const evidence = job.have
    .filter((x) => mentions(text, x.skill))
    .sort((a, b) => b.weight - a.weight)
    .map((x) => x.skill);
  return {
    evidence,
    draft:
      "Target role: " +
      job.role +
      " at " +
      job.company +
      "\n\n" +
      (evidence.length
        ? "Relevant skills mentioned in résumé: " + evidence.join(", ") + "\n\n"
        : "") +
      text,
  };
}
