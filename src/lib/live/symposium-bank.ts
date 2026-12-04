import { LiveError, questionInput, record } from "./domain";

export function symposiumBank(input: unknown) {
  const codes = [
    ...Array.from({length:3},(_,i)=>"IM-R0"+(i+1)),
    ...Array.from({length:47},(_,i)=>"IM-Q"+String(i+1).padStart(2,"0")),
  ];
  if (!Array.isArray(input) || input.length!==codes.length) throw new LiveError("Importeer precies vijftig symposiumvragen.");
  const questions = new Map(input.map(raw=>{
    const input=record(raw);
    // Accept the original private bank, but use the approved one-best-answer format.
    const question=questionInput({...input,...(input.type==="multi" ? {type:"choice",maxSelections:null} : {})});
    return [question.sourceCode,question];
  }));
  const ordered=codes.map(code=>{
    const question=questions.get(code);
    if (!question) throw new LiveError("De vraagbank mist "+code+".");
    return question;
  });
  if (ordered.some(q=>q.type!=="choice" && q.type!=="scale") ||
      ["IM-Q02","IM-Q41"].some(code=>!questions.get(code)?.unknownOption)) {
    throw new LiveError("Gebruik één antwoord per vraag en controleer de schaalvragen.");
  }
  const before=questions.get("IM-Q25")!;
  const after=questions.get("IM-Q26")!;
  if (before.type!=="scale" || after.type!=="scale" || before.text!==after.text ||
      before.scaleMin!==after.scaleMin || before.scaleMax!==after.scaleMax || before.unknownOption!==after.unknownOption) {
    throw new LiveError("Gebruik dezelfde vraagtekst en schaal voor Q25 en Q26.");
  }
  return ordered;
}
