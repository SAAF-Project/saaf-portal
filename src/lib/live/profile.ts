import { LiveError, record, text } from "./domain";

// The optional contact card: four fields and the reason someone leaves them.
export const profileFields = [
  {key:"name", label:"Full name", autoComplete:"name", type:"text"},
  {key:"email", label:"Work email address", autoComplete:"email", type:"email"},
  {key:"jobTitle", label:"Job title", autoComplete:"organization-title", type:"text"},
  {key:"organization", label:"Organisation", autoComplete:"organization", type:"text"},
] as const;
export const profileInterests = [
  {key:"research", label:"I’d like to help with follow-up research."},
  {key:"pilot", label:"I’d like to explore taking part in a pilot."},
] as const;

const ticked = (value: unknown) => value === true || value === "on" || value === "true";

export function profileInput(value: unknown) {
  const raw = record(value);
  const fields = profileFields.map(field => {
    const answer = text(raw[field.key] ?? "", field.label, 150, true);
    if (!answer) throw new LiveError(field.label + " ontbreekt.", 400, "Fill in your " + field.label.toLowerCase() + ".");
    if (field.key === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(answer)) throw new LiveError("Ongeldig e-mailadres.", 400, "Enter a valid email address.");
    return [field.key, answer] as const;
  });
  const interests = profileInterests.map(interest => [interest.key, ticked(raw[interest.key])] as const);
  // Contact details without a reason cannot be used: at least one of the two boxes is ticked.
  if (!interests.some(([, on]) => on)) throw new LiveError("Kies onderzoek, pilot of beide.", 400, "Tick at least one of the two options.");
  return Object.fromEntries([...fields, ...interests]);
}
