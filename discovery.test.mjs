import test from "node:test";
import assert from "node:assert/strict";
import {
  fit,
  extract,
  parse,
  merge,
  plan,
  matches,
  tailor,
  canonical,
} from "./src/match.mjs";
import { normalize } from "./discovery.mjs";
const url = "https://jobs.ashbyhq.com/linear/demo";
const sample = {
  title: "Python engineer",
  location: "India",
  isRemote: true,
  isListed: true,
  jobUrl: url,
  applyUrl: url + "/application",
  descriptionPlain: "Minimum 3+ years of SQL experience. Docker preferred.",
};
const job = normalize("linear", sample);
const profile = {
  role: "engineer",
  location: "india",
  remote: true,
  years: "4",
  threshold: 40,
};
const ranked = { ...job, ...fit(job, ["Python", "SQL"]) };
test("listed HTTPS employer links only", () => {
  assert.ok(job);
  for (const change of [
    { isListed: false },
    { applyUrl: "javascript:alert(1)" },
    { jobUrl: "https://example.test" },
  ])
    assert.equal(normalize("linear", { ...sample, ...change }), undefined);
});
test("score and eligibility estimates are transparent", () => {
  assert.deepEqual(extract("JavaScript, PostgreSQL"), [
    "JavaScript",
    "PostgreSQL",
  ]);
  assert.deepEqual(parse("JS,JavaScript,postgres"), [
    "JavaScript",
    "PostgreSQL",
  ]);
  assert.equal(ranked.score, 80);
  assert.equal(ranked.missing[0].skill, "Docker");
  assert.ok(matches(ranked, profile));
  for (const change of [
    { years: "2" },
    { location: "Boston" },
    { role: "designer" },
  ])
    assert.ok(!matches(ranked, { ...profile, ...change }));
  assert.ok(!matches({ ...ranked, remote: false }, profile));
});
test("new alerts deduplicate across refreshes and preserve decisions", () => {
  let inbox = merge({}, [ranked, ranked], profile, []);
  assert.equal(Object.keys(inbox).length, 1);
  assert.equal(inbox[url].state, "Unread");
  for (const state of ["Reviewed", "Dismissed", "Saved"]) {
    inbox[url].state = state;
    assert.deepEqual(merge(inbox, [ranked], profile, []), inbox);
  }
  assert.deepEqual(
    merge({}, [ranked], profile, [{ link: url + "?ref=test" }]),
    {},
  );
  assert.deepEqual(merge({}, [ranked], { ...profile, threshold: 90 }, []), {});
});
test("confirmation creates once or promotes Saved while preserving local fields", () => {
  const date = "2026-01-01";
  const op = plan(job, [], date);
  assert.equal(op.method, "POST");
  assert.equal(op.body.status, "Applied");
  assert.equal(op.body.applied, date);
  assert.equal(canonical(op.body.link), url);
  for (const status of ["Applied", "Interview", "Offer", "Rejected"])
    assert.equal(plan(job, [{ ...op.body, status }], date), null);
  const saved = plan(
    job,
    [{ id: 7, link: url, status: "Saved", notes: "Keep" }],
    date,
  );
  assert.equal(saved.path, "/jobs/7");
  assert.equal(saved.method, "PATCH");
  assert.equal(saved.body.notes, "Keep");
});
test("tailoring excludes unsupported skills and preserves source", () => {
  const source = "I built a Python project.";
  const { draft, evidence } = tailor(source, ranked);
  assert.deepEqual(evidence, ["Python"]);
  assert.ok(draft.endsWith(source));
  assert.doesNotMatch(draft, /SQL|Docker/);
});

import { readResume } from "./src/resume.mjs";
test("local text import preserves content and rejects invalid inputs", async () => {
  const text = "Synthetic Python résumé";
  assert.equal(await readResume(new File([text], "candidate.txt")), text);
  await assert.rejects(readResume(new File([""], "empty.txt")), /paste/i);
  await assert.rejects(readResume(new File(["abc"], "test.exe")), /PDF/);
  await assert.rejects(readResume({ name: "big.pdf", size: 6000000 }), /5 MB/);
});

import { filters } from "./background.mjs";
test("daily profile allowlist excludes text, file and account fields", () => {
  const x = filters({
    ...profile,
    skills: "Python, SQL",
    threshold: "40",
    years: "0",
    resume: "Synthetic",
    user_id: "blocked",
  });
  assert.deepEqual(Object.keys(x).sort(), [
    "location",
    "remote",
    "role",
    "skills",
    "threshold",
    "years",
  ]);
  assert.equal(x.years, 0);
  assert.equal(x.threshold, 40);
  assert.throws(() => filters({ ...x, threshold: "101" }));
});
test("India and developer aliases preserve experience guardrails", () => {
  const p = {
    ...profile,
    role: "Software Developer",
    location: "India/Pan India",
    years: "0",
    remote: false,
  };
  const j = {
    ...job,
    role: "Junior Backend Engineer",
    location: "Bengaluru",
    years: null,
  };
  assert.ok(matches(j, p));
  assert.ok(matches(j, { ...p, role: "fresher" }));
  assert.ok(!matches({ ...j, role: "Senior Software Engineer" }, p));
  assert.ok(!matches({ ...j, years: 3 }, p));
  assert.ok(!matches({ ...j, location: "Indiana" }, p));
});
