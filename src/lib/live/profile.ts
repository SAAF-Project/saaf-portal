import { LiveError, record, text } from "./domain";

export const profileFields = [
  {key:"name", label:"Voor- en achternaam"},
  {key:"email", label:"Zakelijk e-mailadres"},
  {key:"organization", label:"Organisatie"},
  {key:"sector", label:"Sector", options:["Financiële dienstverlening","Overheid","Technologie","Zorg","Accountancy","Industrie","Overig"]},
  {key:"jobTitle", label:"Functietitel"},
  {key:"functionArea", label:"Functiegebied", options:["Internal Audit","IT Audit","Accountancy","Risk","Compliance","Technology","Toezicht","Onderwijs","Overig"]},
  {key:"auditSize", label:"Omvang auditafdeling", options:["1–5","6–15","16–50","51–100","101–250","250+","N.v.t."]},
] as const;

export function profileInput(value: unknown) {
  const raw = record(value);
  return Object.fromEntries(profileFields.map(field => {
    const answer = text(raw[field.key] ?? "", field.label, 150, true);
    if (answer && field.key === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(answer)) throw new LiveError("Ongeldig e-mailadres.");
    if (answer && "options" in field && !(field.options as readonly string[]).includes(answer)) throw new LiveError("Ongeldige profieloptie.");
    return [field.key, answer];
  }).filter(([, answer]) => answer));
}
