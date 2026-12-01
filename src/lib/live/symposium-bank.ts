import { LiveError, questionInput } from "./domain";

export function symposiumBank(input: unknown) {
  const codes = [
    ...Array.from({length:3},(_,i)=>"IM-R0"+(i+1)),
    ...Array.from({length:47},(_,i)=>"IM-Q"+String(i+1).padStart(2,"0")),
  ];
  if (!Array.isArray(input) || input.length!==codes.length) throw new LiveError("Importeer precies vijftig symposiumvragen.");
  const questions = new Map(input.map(raw=>{
    const question=questionInput(raw);
    return [question.sourceCode,question];
  }));
  const ordered=codes.map(code=>{
    const question=questions.get(code);
    if (!question) throw new LiveError("De vraagbank mist "+code+".");
    return question;
  });
  const expectedMulti = ["IM-R03","IM-Q11","IM-Q17","IM-Q28","IM-Q29","IM-Q31","IM-Q42","IM-Q43","IM-Q45"];
  if (ordered.filter(q=>q.type==="multi").map(q=>q.sourceCode).join()!==expectedMulti.join() ||
      ["IM-Q29","IM-Q45"].some(code=>questions.get(code)?.maxSelections!==3) ||
      ["IM-Q02","IM-Q41"].some(code=>!questions.get(code)?.unknownOption)) {
    throw new LiveError("Controleer de schaalvragen en de maximumkeuzes in de vraagbank.");
  }
  const before=questions.get("IM-Q25")!;
  const after=questions.get("IM-Q26")!;
  if (before.type!=="scale" || after.type!=="scale" || before.text!==after.text ||
      before.scaleMin!==after.scaleMin || before.scaleMax!==after.scaleMax || before.unknownOption!==after.unknownOption) {
    throw new LiveError("Gebruik dezelfde vraagtekst en schaal voor Q25 en Q26.");
  }
  return ordered;
}
