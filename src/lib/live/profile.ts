import { LiveError, record, text } from "./domain";

const profileOptions = (values: [string, string?][]) => values.map(([value, label = value]) => ({value, label}));

export const profileFields = [
  {key:"name", label:"Full name"},
  {key:"email", label:"Work email address"},
  {key:"organization", label:"Organisation"},
  {key:"sector", label:"Sector", options:profileOptions([
    ["Financiële dienstverlening", "Financial services"], ["Overheid", "Government"], ["Technologie", "Technology"],
    ["Zorg", "Healthcare"], ["Accountancy"], ["Industrie", "Industry"], ["Overig", "Other"],
  ])},
  {key:"jobTitle", label:"Job title"},
  {key:"functionArea", label:"Professional area", options:profileOptions([
    ["Internal Audit"], ["IT Audit"], ["Accountancy"], ["Risk"], ["Compliance"], ["Technology"],
    ["Toezicht", "Regulation and oversight"], ["Onderwijs", "Education"], ["Overig", "Other"],
  ])},
  {key:"auditSize", label:"Audit team size", options:profileOptions([
    ["1–5"], ["6–15"], ["16–50"], ["51–100"], ["101–250"], ["250+"], ["N.v.t.", "Not applicable"],
  ])},
] as const;

export function profileInput(value: unknown) {
  const raw = record(value);
  return Object.fromEntries(profileFields.map(field => {
    const answer = text(raw[field.key] ?? "", field.label, 150, true);
    if (answer && field.key === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(answer)) throw new LiveError("Ongeldig e-mailadres.", 400, "Enter a valid email address.");
    if (answer && "options" in field && !field.options.some(option => option.value === answer)) throw new LiveError("Ongeldige profieloptie.", 400, "Choose one of the available profile options.");
    return [field.key, answer];
  }).filter(([, answer]) => answer));
}
