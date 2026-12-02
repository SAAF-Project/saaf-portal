import { existsSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { ADMIN_ITEM, ARCHIVED_PAGES, NAV_GROUPS, activeGroupId, isActive, pageOf } from "./navGroups";

const items = NAV_GROUPS.flatMap((g) => g.items);

describe("navigation groups", () => {
  it("has six groups, each with at least one page", () => {
    expect(NAV_GROUPS.map((g) => g.id)).toEqual(["work", "community", "hardening", "visualised", "learn", "build"]);
    for (const g of NAV_GROUPS) expect(g.items.length).toBeGreaterThan(0);
  });

  it("lists every page once", () => {
    const hrefs = items.map((i) => i.href);
    expect(new Set(hrefs).size).toBe(hrefs.length);
  });

  it("links only to pages that exist", () => {
    for (const item of [...items, ADMIN_ITEM]) {
      const route = pageOf(item.href).slice(1);
      const exists = ["src/app/(authenticated)", "src/app"].some(root => existsSync(resolve(process.cwd(), root, route, "page.tsx")));
      expect(exists, item.href).toBe(true);
    }
  });

  it("covers every page except admin and earlier sessions, so nothing drops out of the bar by accident", () => {
    const pages = readdirSync(resolve(process.cwd(), "src/app/(authenticated)"), { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => `/${d.name}`)
      .filter((p) => p !== ADMIN_ITEM.href && !ARCHIVED_PAGES.includes(p));
    expect([...new Set(items.map((i) => pageOf(i.href)))].filter(page => pages.includes(page)).sort()).toEqual(pages.sort());
  });

  it("marks the group of the current page, sub-pages included", () => {
    expect(activeGroupId("/dashboard")).toBe("work");
    expect(activeGroupId("/visualised")).toBe("visualised");
    expect(activeGroupId("/e-learning")).toBe("learn");
    expect(activeGroupId("/hardening")).toBe("hardening");
    expect(activeGroupId("/standards")).toBe("hardening");
    expect(activeGroupId("/demo")).toBe("hardening");
    expect(activeGroupId("/sessions")).toBe("learn");
    expect(activeGroupId("/agent-library/some-agent")).toBe("build");
    expect(activeGroupId("/login")).toBeNull();
  });

  it("lists one sub-item per visualisation folder, plus All views", () => {
    const folders = readdirSync(resolve(process.cwd(), "src/components/temple/views"), { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name)
      .sort();
    const group = NAV_GROUPS.find((g) => g.id === "visualised")!;
    const ids = group.items.map((i) => new URLSearchParams(i.href.split("?")[1] ?? "").get("view")).filter((v) => v && v !== "all");
    expect(ids.sort()).toEqual(folders);
    expect(group.items[0].href).toBe("/visualised#/?view=all");
    expect(group.items.map((i) => i.href)).toContain("/visualised#/?view=standards");
    expect(group.items.at(-1)).toMatchObject({ href: "/visualised#/?view=living-map", label: "Agent overview" });
  });

  it("does not treat a page as active for a longer route with the same start", () => {
    expect(isActive("/tracks", "/tracks")).toBe(true);
    expect(isActive("/tracks/3a", "/tracks")).toBe(true);
    expect(isActive("/tracksx", "/tracks")).toBe(false);
  });
});
