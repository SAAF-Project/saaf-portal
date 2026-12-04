import { describe, expect, it } from "vitest";
import { csvCell, questionInput, score, validAnswer, operatorNames } from "./domain";
import { assertOrigin, canOperate, commitment, authorizedExport, exportCredential } from "./security";
const choice = { text:"Welke?",type:"choice",options:[{value:"A",label:"Een"},{value:"B",label:"Twee"}] };
describe("SAAF Live boundaries", () => {
  it("rejects duplicate choices, invalid scales and quiz answers not in choices", () => {
    expect(()=>questionInput({...choice, options:[choice.options[0],choice.options[0]]})).toThrow();
    expect(()=>questionInput({text:"score",type:"scale",scaleMin:0,scaleMax:100})).toThrow();
    expect(()=>questionInput({...choice,type:"quiz",correctAnswer:"Z",answerSource:"verified"})).toThrow();
    expect(()=>questionInput({...choice,type:"quiz",correctAnswer:"A",answerSource:""})).toThrow();
  });
  it("accepts only canonical scale values, not coercion or out-of-range", () => {
    const q=questionInput({text:"score",type:"scale",scaleMin:0,scaleMax:10});
    expect(validAnswer(q,"0")).toBe("0");
    for (const value of ["01"," 1","1.5","11",1,null]) expect(()=>validAnswer(q,value)).toThrow();
  });
  it("gives no audience point for tie or no responses",()=>{
    expect(score([{value:"A",count:5},{value:"B",count:5}],"A","A")).toMatchObject({tie:true,audience_point:0,ai_point:1});
    expect(score([{value:"A",count:0}],"A",null).audience_point).toBe(0);
    expect(score([{value:"A",count:0}],"A","A").ai_point).toBe(0);
    expect(score([{value:"A",count:6},{value:"B",count:5}],"A","B")).toMatchObject({audience_point:1,ai_point:0});
  });
  it("neutralizes spreadsheet formulas, quotes and newlines",()=>{
    expect(csvCell("  =SUM(A1)")).toBe('"\'  =SUM(A1)"');
    expect(csvCell('A"B\nC')).toBe('"A""B\nC"');
  });
  it("enforces role and same-origin writes",()=>{
    expect(canOperate({ownerUsername:"alice",operators:["bob"]},"bob")).toBe(true);
    expect(canOperate({ownerUsername:"alice",operators:[]},"bob")).toBe(false);
    expect(()=>assertOrigin(new Request("https://saaf.test/api",{headers:{origin:"https://evil.test"}}))).toThrow();
    expect(()=>assertOrigin(new Request("https://saaf.test/api"))).toThrow();
    expect(()=>assertOrigin(new Request("https://saaf.test/api",{headers:{origin:"https://saaf.test"}}))).not.toThrow();
    expect(operatorNames(["MSACC","msacc"])).toEqual(["msacc"]);
  });
  it("binds AI commitment to question, choice and unpredictable nonce",()=>{
    const base=commitment("q1","A","nonce");
    expect(base).not.toBe(commitment("q2","A","nonce"));
    expect(base).not.toBe(commitment("q1","B","nonce"));
    expect(base).not.toBe(commitment("q1","A","other"));
  });
  it("machine export token is event-scoped and fails closed when unset",()=>{
    delete process.env.LIVE_EXPORT_SECRET;
    expect(authorizedExport(new Request("http://local"),"event")).toBe(false);
    process.env.LIVE_EXPORT_SECRET="synthetic-unit-test-secret-at-least-32-chars";
    const key=exportCredential("event")!;
    const request=new Request("http://local",{headers:{authorization:"Bearer "+key}});
    expect(authorizedExport(request,"event")).toBe(true);
    expect(authorizedExport(request,"other")).toBe(false);
    delete process.env.LIVE_EXPORT_SECRET;
  });
});
