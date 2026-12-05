// Public programme metadata only; operators import the private question bank.
const range = (start:number,end:number) => Array.from({length:end-start+1},(_,i)=>`IM-Q${String(start+i).padStart(2,"0")}`);
export const livePanels = [
  {key:"arrival",title:"Welkom",audienceTitle:"Welcome questions",codes:["IM-R01","IM-R02","IM-R03"]},
  {key:"opening",title:"Opening",audienceTitle:"Opening questions",codes:range(1,3)},
  {key:"saaf",title:"SAAF",audienceTitle:"Questions about SAAF",codes:range(4,5)},
  {key:"regulators",title:"Toezicht",audienceTitle:"Regulation and oversight",codes:range(7,13)},
  {key:"academia",title:"Academische wereld",audienceTitle:"Academic panel",codes:range(14,20)},
  {key:"associations",title:"Beroepsverenigingen",audienceTitle:"Professional associations",codes:range(21,24)},
  {key:"technology-talk",title:"Technology · presentatie",audienceTitle:"Technology presentation",codes:range(28,30)},
  {key:"technology-panel",title:"Technology · panel",audienceTitle:"Technology panel",codes:range(31,34)},
  {key:"innovators",title:"Innovatieve auditafdelingen",audienceTitle:"Innovative audit teams",codes:["IM-Q35","IM-Q37"]},
  {key:"accountancy",title:"Accountancy",audienceTitle:"Accountancy",codes:range(38,44)},
  {key:"leen",title:"Integratie",audienceTitle:"Stakeholder perspectives",codes:range(45,46)},
];
export const panelForSourceCode = (code:string|null|undefined) => livePanels.find(panel=>panel.codes.includes(code ?? ""))?.key ?? null;
