import { panelForSourceCode } from "./panels";
const PRIVATE_SYMPOSIUM_QUESTIONS = new Set(["IM-Q06","IM-Q36","IM-Q47"]);

export type QuestionType = "choice" | "scale" | "quiz" | "multi";
export type QuestionStatus = "draft" | "open" | "closed" | "revealed";
export type Option = { value: string; label: string; exclusive?: boolean };
export type QuestionInput = {
  text: string; type: QuestionType; options: Option[]; scaleMin: number; scaleMax: number;
  correctAnswer: string | null; answerSource: string;
  sourceCode?: string | null; maxSelections?: number | null; unknownOption?: boolean; participantOnly?: boolean;
  panelKey?: string | null;
};
export class LiveError extends Error {
  constructor(message: string, public status = 400, public audienceMessage?: string) { super(message); }
}
export function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new LiveError("Ongeldige invoer.");
  return value as Record<string, unknown>;
}
export function text(value: unknown, label: string, max = 200, optional = false): string {
  if (typeof value !== "string" || (!optional && !value.trim()) || value.length > max) throw new LiveError(label + " is ongeldig.");
  return value.trim();
}
export function questionInput(value: unknown): QuestionInput {
  const input = record(value);
  const type = input.type;
  if (type !== "choice" && type !== "scale" && type !== "quiz" && type !== "multi") throw new LiveError("Onbekend vraagtype.");
  const question = text(input.text, "Vraag", 400);
  const scaleMin = type === "scale" ? Number(input.scaleMin) : 1;
  const scaleMax = type === "scale" ? Number(input.scaleMax) : 5;
  if (!Number.isInteger(scaleMin) || !Number.isInteger(scaleMax) || scaleMin < 0 || scaleMax > 10 || scaleMax <= scaleMin) throw new LiveError("Gebruik een schaal tussen 0 en 10.");
  let options: Option[] = [];
  if (type !== "scale") {
    if (!Array.isArray(input.options) || input.options.length < 2 || input.options.length > 12) throw new LiveError("Gebruik twee tot twaalf opties.");
    options = input.options.map((raw) => {
      const item = record(raw);
      const value = text(item.value, "Optiewaarde", 30);
      if (!/^[a-zA-Z0-9_-]+$/.test(value)) throw new LiveError("Ongeldige optiewaarde.");
      return { value, label: text(item.label, "Optietekst", 160), ...(type === "multi" && item.exclusive === true ? {exclusive:true} : {}) };
    });
    if (new Set(options.map(o => o.value)).size !== options.length) throw new LiveError("Optiewaarden moeten uniek zijn.");
  }
  const correctAnswer = type === "quiz" ? text(input.correctAnswer, "Juiste antwoord", 30) : null;
  if (correctAnswer && !options.some(o => o.value === correctAnswer)) throw new LiveError("Het juiste antwoord ontbreekt in de opties.");
  const answerSource = type === "quiz" ? text(input.answerSource, "Bron/toelichting bij het juiste antwoord", 2000) : "";
  const sourceCode = input.sourceCode == null ? null : text(input.sourceCode, "Vraagcode", 30);
  if (sourceCode && !/^[A-Z0-9-]+$/.test(sourceCode)) throw new LiveError("Ongeldige vraagcode.");
  if (sourceCode?.startsWith("IM-") && type === "multi") throw new LiveError("Kies voor symposiumvragen één beste antwoord.");
  const maxSelections = type === "multi" ? input.maxSelections ?? options.length : null;
  if (maxSelections !== null && (typeof maxSelections !== "number" || !Number.isInteger(maxSelections) || maxSelections < 1 || maxSelections > options.length)) {
    throw new LiveError("Ongeldig maximum voor het aantal keuzes.");
  }
  const participantOnly = input.participantOnly === true || PRIVATE_SYMPOSIUM_QUESTIONS.has(sourceCode ?? "");
  if (type === "quiz" && participantOnly) throw new LiveError("Een wedstrijdvraag moet openbaar zijn.");
  return {
    text: question, type, options, scaleMin, scaleMax, correctAnswer, answerSource, sourceCode, maxSelections,
    unknownOption: type === "scale" && input.unknownOption === true, participantOnly,
    panelKey: participantOnly || type === "quiz" ? null : panelForSourceCode(sourceCode),
  };
}
type AnswerQuestion = {type: string; options: unknown; scaleMin: number; scaleMax: number; unknownOption?: boolean; maxSelections?: number | null};
export function validAnswer(q: AnswerQuestion, value: unknown): string {
  const options = optionsFor(q);
  if (q.type === "multi") {
    if (!Array.isArray(value) || !value.length || value.length > (q.maxSelections ?? options.length)
      || new Set(value).size !== value.length || value.some(v => !options.some(o => o.value === v))) {
      throw new LiveError("Kies een geldig aantal verschillende opties.", 400, "Choose a valid number of different options.");
    }
    const selected = options.filter(o => value.includes(o.value));
    if (selected.length > 1 && selected.some(o => o.exclusive)) throw new LiveError("Deze optie kan alleen worden gekozen.", 400, "Choose this option on its own.");
    return JSON.stringify(selected.map(o => o.value));
  }
  if (typeof value !== "string" || !options.some(o => o.value === value)) throw new LiveError("Kies een geldige antwoordoptie.", 400, "Choose one of the available answers.");
  return value;
}
export function displayAnswer(type: string, value: string): string | string[] {
  return type === "multi" ? JSON.parse(value) as string[] : value;
}
export function optionsFor(q: AnswerQuestion, language: "nl" | "en" = "nl"): Option[] {
  if (q.type !== "scale") return q.options as Option[];
  const options = Array.from({length: q.scaleMax - q.scaleMin + 1}, (_, i) => ({ value: String(q.scaleMin + i), label: String(q.scaleMin + i) }));
  if (q.unknownOption) options.push({value:"unknown",label:language === "en" ? "Unknown" : "Onbekend"});
  return options;
}
export function countsFor(options: Option[], values: {value: string; count: number}[]) {
  return options.map(o => ({ ...o, count: values.find(v => v.value === o.value)?.count || 0 }));
}
export function score(counts: {value: string; count: number}[], correct: string, ai: string | null) {
  const maximum = Math.max(0, ...counts.map(c => c.count));
  const leaders = counts.filter(c => c.count === maximum && maximum > 0);
  const audienceAnswer = leaders.length === 1 ? leaders[0].value : null;
  return { audience_answer: audienceAnswer, tie: leaders.length > 1, audience_point: audienceAnswer === correct ? 1 : 0, ai_point: maximum > 0 && ai === correct ? 1 : 0 };
}
export function csvCell(value: unknown): string {
  let cell = String(value ?? "");
  if (/^[\s]*[=+@-]/.test(cell)) cell = "'" + cell;
  return '"' + cell.replaceAll('"', '""') + '"';
}
export function operatorNames(value: unknown): string[] {
  if (!Array.isArray(value) || value.length > 20) throw new LiveError("Maximaal twintig operators.");
  return [...new Set(value.map(v => {
    const name = text(v, "GitHub-gebruikersnaam", 39).toLowerCase();
    if (!/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(name)) throw new LiveError("Ongeldige GitHub-gebruikersnaam.");
    return name;
  }))];
}
