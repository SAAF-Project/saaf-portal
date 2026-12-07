import { describe, expect, it } from "vitest";
import { phoneRounds } from "./phone-order";

const q = (code: string, position: number, opened: number, extra: object = {}) =>
  ({ id: code, source_code: code, position, opened_at: new Date(Date.UTC(2026, 11, 8, 9, 0, opened)).toISOString(), ...extra });
const codes = (rounds: { key: string; questions: { id: string }[] }[]) => rounds.map(round => [round.key, round.questions.map(item => item.id)]);

describe("order of the questions on the phone", () => {
  it("keeps the newest question at the top and numbers a set released together from the bottom up", () => {
    const together = [14, 15, 16, 17, 18, 19, 20].map(n => q("Q" + n, n, 50));
    const rounds = [
      { key: "regulators", title: "Regulation and oversight", questions: [q("Q07", 7, 20), q("Q08", 8, 30)] },
      { key: "academia", title: "Academic panel", questions: together },
    ];
    expect(codes(phoneRounds(rounds))).toEqual([
      ["academia", ["Q20", "Q19", "Q18", "Q17", "Q16", "Q15", "Q14"]],
      ["regulators", ["Q08", "Q07"]],
    ]);
  });

  it("puts a participant's own question in the round it was asked in, not above the newest question", () => {
    const saaf = { key: "saaf", title: "Questions about SAAF", questions: [q("Q05", 5, 12), q("Q04", 4, 10)] };
    const own = [q("Q06", 6, 14, { round_key: "saaf", round_title: "Questions about SAAF" })];
    expect(codes(phoneRounds([saaf], own))).toEqual([["saaf", ["Q06", "Q05", "Q04"]]]);
    const next = { key: "regulators", title: "Regulation and oversight", questions: [q("Q07", 7, 20)] };
    expect(codes(phoneRounds([next, saaf], own))).toEqual([["regulators", ["Q07"]], ["saaf", ["Q06", "Q05", "Q04"]]]);
  });

  it("shows an own question whose round has no public question yet, and one without a round", () => {
    const own = [q("Q36", 36, 40, { round_key: "innovators", round_title: "Innovative audit teams" }), q("X", 99, 5)];
    const rounds = phoneRounds([{ key: "saaf", title: "Questions about SAAF", questions: [q("Q04", 4, 10)] }], own);
    expect(rounds.map(round => [round.key, round.title])).toEqual([["innovators", "Innovative audit teams"], ["saaf", "Questions about SAAF"], ["for-you", "Questions for you"]]);
  });

  it("keeps the server order when an older response has no positions, and does not change its input", () => {
    const round = { key: "arrival", title: "Welcome questions", questions: [{ id: "R01" }, { id: "R02" }] };
    expect(codes(phoneRounds([round]))).toEqual([["arrival", ["R01", "R02"]]]);
    const saaf = { key: "saaf", title: "Questions about SAAF", questions: [q("Q04", 4, 10)] };
    phoneRounds([saaf], [q("Q06", 6, 14, { round_key: "saaf" })]);
    expect(saaf.questions).toHaveLength(1);
  });
});
