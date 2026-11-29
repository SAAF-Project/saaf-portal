import { afterEach, describe, expect, it } from "vitest";
import { mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { externalReviewFile, getReviewedAgents, getReviewSnapshot, parseRegistry } from "./agent-reviews";

const dirs: string[] = [];
const temp = () => { const dir = mkdtempSync(join(tmpdir(), "saaf-reviews-")); dirs.push(dir); return dir; };
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });
const row = { repo: "synthetic-private-agent", verdict: "reviewed", category: "Example", tags: ["synthetic"], quality: { hasTests: true, testCount: 1, hasSamples: true } };

describe("private review source", () => {
  it("preserves reviewed metadata only when an external valid source is configured", () => {
    const file = join(temp(), "reviews.json");
    writeFileSync(file, JSON.stringify({ reviews: [row] }));
    expect(getReviewedAgents(file)[row.repo]).toEqual({ category: row.category, tags: row.tags, quality: row.quality });
    expect(getReviewedAgents("")[row.repo]).toBeUndefined();
    writeFileSync(file, "broken");
    expect(getReviewedAgents(file)[row.repo]).toBeUndefined();
    rmSync(file);
    expect(getReviewedAgents(file)[row.repo]).toBeUndefined();
  });
  it("does not promote a non-reviewed record and rejects invalid records", () => {
    const file = join(temp(), "reviews.json");
    writeFileSync(file, JSON.stringify({ reviews: [{ ...row, verdict: "not-yet" }] }));
    expect(getReviewedAgents(file)[row.repo]).toBeUndefined();
    expect(parseRegistry({ reviews: [{ ...row, quality: { hasTests: "yes" } }] })).toBeNull();
    expect(parseRegistry({ reviews: [{ ...row, repo: "../../secret" }] })).toBeNull();
  });
  it("revokes prior private records when the source changes and rejects partial invalid sources", () => {
    const file = join(temp(), "reviews.json");
    writeFileSync(file, JSON.stringify({ reviews: [row] }));
    expect(getReviewedAgents(file)[row.repo]).toBeDefined();
    writeFileSync(file, JSON.stringify({ reviews: [{ ...row, verdict: "not-yet" }] }));
    expect(getReviewedAgents(file)[row.repo]).toBeUndefined();
    writeFileSync(file, JSON.stringify({ reviews: [row, { ...row, repo: "synthetic-other", verdict: "invented" }] }));
    expect(getReviewedAgents(file)[row.repo]).toBeUndefined();
  });
  it("rejects repository-local paths, relative paths and outside symlinks into the checkout", () => {
    const root = temp();
    const inside = join(root, "private.json");
    writeFileSync(inside, "{}");
    const outside = join(temp(), "link.json");
    symlinkSync(inside, outside);
    expect(externalReviewFile(inside, root)).toBeNull();
    expect(externalReviewFile(outside, root)).toBeNull();
    expect(externalReviewFile("private.json", root)).toBeNull();
    const file = join(temp(), "outside.json");
    writeFileSync(file, "{}");
    expect(externalReviewFile(file, root)).toBe(realpathSync(file));
  });
  it("does not restore an overridden public verdict when the configured source fails", () => {
    const name = Object.keys(getReviewedAgents(""))[0];
    expect(name).toBeTruthy();
    const file = join(temp(), "reviews.json");
    writeFileSync(file, JSON.stringify({ reviews: [{ ...row, repo: name.toUpperCase(), verdict: "not-yet" }] }));
    expect(getReviewedAgents(file)[name]).toBeUndefined();
    writeFileSync(file, "broken");
    expect(getReviewSnapshot(file).sourceStatus).toBe("unavailable");
    expect(Object.keys(getReviewedAgents(file))).toHaveLength(0);
    rmSync(file);
    expect(Object.keys(getReviewedAgents(file))).toHaveLength(0);
    expect(getReviewedAgents("")[name]).toBeDefined();
  });
  it("rejects ambiguous duplicate identities instead of accepting the last positive", () => {
    expect(parseRegistry({ reviews: [{ ...row, verdict: "not-yet" }, { ...row, repo: row.repo.toUpperCase() }] })).toBeNull();
    const file = join(temp(), "reviews.json");
    writeFileSync(file, JSON.stringify({ reviews: [row, row] }));
    expect(getReviewSnapshot(file).sourceStatus).toBe("unavailable");
    expect(Object.keys(getReviewedAgents(file))).toHaveLength(0);
  });
});

describe("public review snapshot", () => {
  it("contains only approved public names and minimal non-personal fields", () => {
    const registry = JSON.parse(readFileSync("public/data/agent-reviews.json", "utf8"));
    const snapshot = JSON.parse(readFileSync("data/public-review-repositories.json", "utf8"));
    expect(parseRegistry(registry)).not.toBeNull();
    expect(registry.reviews.length).toBeGreaterThan(0);
    for (const file of readdirSync("reviews/agents")) {
      expect(snapshot.repositories).toContain(file.replace(/\.md$/, ""));
    }
    for (const item of registry.reviews) {
      expect(snapshot.repositories).toContain(item.repo);
      expect(Object.keys(item).sort()).toEqual(["category", "quality", "repo", "tags", "verdict"]);
      for (const key of Object.keys(item.quality)) expect(["hasTests", "testCount", "hasSamples"]).toContain(key);
    }
  });
});
