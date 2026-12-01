import seed from "./symposium-seed.json";
import { questionInput } from "./domain";
// Synthetic rehearsal bank. The real question bank is imported privately by an operator.
export const symposiumQuestions = seed.questions.map(question => questionInput({
  ...question,
  ...(question.type === "scale" ? { text: question.text + " (1 = helemaal niet zeker; 5 = zeer zeker)" } : {}),
}));
