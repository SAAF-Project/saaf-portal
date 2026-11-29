// Unit tests execute server modules in Node, outside Next's React-server resolver.
// The real server-only marker remains in application builds; never alias it there.
import { vi } from "vitest";
vi.mock("server-only", () => ({}));
