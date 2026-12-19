import fs from "node:fs/promises";
import {prepareOfficialForm} from "./official-form.mjs";
const l=JSON.parse(await fs.readFile(process.argv[2],"utf8")),now=Date.now();
const names=new Set(["세비야","US사수올로","FSV마인츠05","엑셀시오르 로테르담"]);
const selected=l.records.filter(r=>r.sport==="축구"&&r.startMs>=1797685200000&&r.startMs<=1797694200000&&names.has(r.home));
let reports=[];
for(const r of selected){
 const diagnosticOnly=r.startMs-now<10*60000;
 const x=await prepareOfficialForm([r],l.records,{diagnosticOnly,now:()=>now});
 if(diagnosticOnly&&x.entries.length)throw Error("RETROSPECTIVE_FORM_LEAK");
 reports.push(...x.report.results);
}
console.log("EUROPE_FORM_READ_ONLY "+JSON.stringify({requested:selected.length,ready:reports.filter(r=>r.reason==="FORM_READY").length,results:reports,officialChanged:false}));
if(selected.length<3||reports.filter(r=>r.reason==="FORM_READY").length<3)throw Error("EUROPE_FORM_COVERAGE_NOT_DEMONSTRATED");
