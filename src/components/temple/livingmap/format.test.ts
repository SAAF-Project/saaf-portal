import { describe, expect, it } from "vitest";
import { mandateMarkedPrivate, shortRepo, whenUtc } from "./format";

describe("format", () => {
  it("writes a date in UTC", () => {
    expect(whenUtc("2026-11-29T22:19:42+00:00")).toBe("29 Nov 2026, 22:19 UTC");
    expect(whenUtc("2026-11-30T01:05:00+02:00")).toBe("29 Nov 2026, 23:05 UTC");
  });
  it("leaves what is not a date alone", () => {
    expect(whenUtc("soon")).toBe("soon");
    expect(whenUtc(null)).toBeNull();
  });
  it("names a repo without its owner", () => {
    expect(shortRepo("SAAF-Project/example")).toBe("example");
    expect(shortRepo("example")).toBe("example");
  });
  it("knows when the owners marked the mandate private", () => {
    expect(mandateMarkedPrivate("standard_is_shared_mandate_is_private")).toBe(true);
    expect(mandateMarkedPrivate("everything_shared")).toBe(false);
    expect(mandateMarkedPrivate(undefined)).toBe(false);
  });
});
