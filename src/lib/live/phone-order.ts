// Order of the question cards on the phone. No imports: this file is part of the client bundle.
export type PhoneQuestion = { id: string; opened_at?: string; position?: number };
export type PhoneRound<Q extends PhoneQuestion> = { key: string; title: string; questions: Q[] };
type OwnRound = { round_key?: string | null; round_title?: string | null };

const started = (question: PhoneQuestion) => (question.opened_at ? Date.parse(question.opened_at) || 0 : 0);

// Newest first. Questions released together run from the highest number down, so the list always
// reads from the bottom up, whether the operator starts them one by one or as a whole set.
export const newestFirst = (a: PhoneQuestion, b: PhoneQuestion) => started(b) - started(a) || (b.position ?? 0) - (a.position ?? 0);

// A participant's own (shielded) questions take their place in the round they were asked in, like any
// other question of that block. They never get a fixed spot above the newest question.
export function phoneRounds<Q extends PhoneQuestion>(rounds: PhoneRound<Q>[], own: (Q & OwnRound)[] = []): PhoneRound<Q>[] {
  const merged = new Map<string, PhoneRound<Q>>(rounds.map(round => [round.key, { ...round, questions: [...round.questions] }]));
  for (const question of own) {
    const key = question.round_key || "for-you";
    if (!merged.has(key)) merged.set(key, { key, title: question.round_title || "Questions for you", questions: [] });
    const round = merged.get(key)!;
    if (!round.questions.some(item => item.id === question.id)) round.questions.push(question);
  }
  const result = [...merged.values()].filter(round => round.questions.length);
  for (const round of result) round.questions.sort(newestFirst);
  return result.sort((a, b) => newestFirst(a.questions[0], b.questions[0]));
}
