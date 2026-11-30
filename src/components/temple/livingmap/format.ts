/** "2026-11-29T22:19:42+00:00" as "29 Nov 2026, 22:19 UTC". Anything that is not a date comes back unchanged. */
export function whenUtc(iso: string | null): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const month = d.toLocaleString("en-GB", { month: "short", timeZone: "UTC" });
  const time = d.toLocaleString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "UTC" });
  return `${d.getUTCDate()} ${month} ${d.getUTCFullYear()}, ${time} UTC`;
}

/** A repo's own name without the owner. */
export const shortRepo = (repo: string): string => repo.split("/").pop() ?? repo;

/** Whether the owners wrote that the mandate is private (the `sharing` field of the mandate block). */
export const mandateMarkedPrivate = (sharing: string | undefined): boolean => !!sharing && /private/i.test(sharing);
