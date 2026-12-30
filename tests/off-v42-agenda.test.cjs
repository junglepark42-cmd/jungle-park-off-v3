const fs=require('fs'),vm=require('vm'),assert=require('assert/strict');
const html=fs.readFileSync(require('path').join(__dirname,'..','index.html'),'utf8'),js=html.match(/<script>([\s\S]*?)<\/script>/)[1].replace(/loadMembers\(\)\.then\(renderLogin\)\.catch\([^\n]*\);/,'');
const els=new Map(),make=()=>({value:'',innerHTML:'',textContent:'',style:{},classList:{add(){},remove(){},contains(){return false},toggle(){}},addEventListener(){},appendChild(){},focus(){}});
const document={getElementById(id){if(!els.has(id))els.set(id,make());return els.get(id)},querySelector(){return null},querySelectorAll(){return[]},createElement:make};
let calls=[],responses=[],confirmations=[],allow=true;
const ctx=vm.createContext({document,window:{addEventListener(){}},requestAnimationFrame:cb=>cb(),console,setTimeout:()=>0,localStorage:{getItem(){return null},removeItem(){}},confirm:msg=>{confirmations.push(msg);return allow;},prompt:()=>'',fetch:async(url,opt)=>{calls.push({url,opt});let r=responses.shift();if(!r)throw Error('Missing mock response');return {ok:r.ok!==false,status:r.status||200,json:async()=>r.rows};}});
vm.runInContext(js,ctx);const run=code=>vm.runInContext(code,ctx);
run(`CUR='herve';TASKOWNER='all';toast=()=>{};renderCRM=()=>{};
MEMBERS=[{id:'herve',prenom:'Hervé',emoji:'H'},{id:'ines',prenom:'Inès',emoji:'I'}];
TASKS=[{id:'t1',name:'DLC',type:'rec',day:'0',freq:'hebdo',who:['herve','ines'],agenda:{priority:'haute',duration:30,slots:{'2027-01-04':{date:'2027-01-05',start:'14:00',end:'14:30'}}}},{id:'t2',name:'RDV',type:'exc',dateExc:'2027-01-05',who:['ines'],cat:'rdv',agenda:{slots:{'2027-01-05':{date:'2027-01-05',start:'10:00',end:'11:00'}}}},{id:'t3',name:'Administratif',type:'exc',dateExc:'2027-01-05',cat:'compta',who:['ines'],agenda:{duration:30,priority:'haute'}}];
PROJS=[];PARTS=[];PUBS=[];TS={};VERSIONS.set('off_taches:t1',0);pickPlanDay(td());`);
const get=code=>JSON.parse(run('JSON.stringify('+code+')'));

(async()=>{
const test=async(name,fn)=>{await fn();console.log('PASS',name)};
run("TASKOWNER='ines';WK=0;PLAN_DAY='2027-01-05';renderTeam=()=>{};refreshPlanning=()=>{};PROJS=[{id:'p',name:'Salle',who:'herve',missions:[{id:'m',text:'Tapisserie',workSlots:[{id:'s',date:'2027-01-05',start:'13:00',end:'14:30',people:['ines','herve'],note:'Garder',done:false}]}]}];VERSIONS.set('off_projets:p',0);VERSIONS.set('off_taches:t2',0);");
const monday="2027-01-04",tuesday="2027-01-05";
const entry=(ds)=>"({ds:'"+ds+"',d:new Date('"+ds+"T12:00:00'),entries:planEntries('"+ds+"',"+(ds===monday?0:1)+",0,'ines')})";
await test('render day and week read-only, real 9 to 18 blocks',()=>{
 const snapshot=get('[TASKS,PROJS,TS]');
 const day=run("v5Calendar(["+entry(tuesday)+"],'day')"),week=run("v5Calendar(["+entry(monday)+","+entry(tuesday)+"],'week')");
 assert.match(day,/09:00/);assert.match(day,/18:00/);assert.match(day,/data-v5-scale=/);assert.match(day,/v5-card-time/);assert.match(week,/height:60px/);assert.match(day,/RDV/);assert.match(day,/Tapisserie/);
 assert.match(week,/data-v5-date="2027-01-04"/);assert.match(week,/data-v5-date="2027-01-05"/);assert.deepEqual(get('[TASKS,PROJS,TS]'),snapshot);assert.equal(calls.length,0);
});
await test('readable small cards and reversible adaptive time scale',()=>{
 const events="[{title:'Point équipe',kind:'task',plan:{start:'10:00',end:'10:10'},people:['ines']},{title:'Important — Remplir le plan de communication',kind:'task',plan:{start:'10:10',end:'10:30'},people:['ines']},{title:'Démonter et ranger les décorations de Noël',kind:'task',plan:{start:'13:00',end:'15:30'},people:['ines','herve']}]";
 const scale=run("v5DayScale("+events+",540,1080)");
 ctx.testScale=scale;
 assert.ok(run("v5Y(testScale,610)-v5Y(testScale,600)")>=85);
 assert.ok(run("v5Y(testScale,630)-v5Y(testScale,610)")>=105);
 assert.ok(run("v5Y(testScale,930)-v5Y(testScale,780)")<200);
 for(const t of [540,585,600,605,610,625,630,750,780,930,1080])assert.ok(Math.abs(run("v5Minute(testScale,v5Y(testScale,"+t+"))")-t)<1e-8);
 assert.deepEqual(get("v5DropRange({start:'10:00',end:'10:10'},'2027-01-04',v5Minute(testScale,v5Y(testScale,630))-600,540,1080)"),{date:monday,start:'10:30',end:'10:40'});
});
await test('overlapping slots have separate lanes',()=>{const out=get("v5Lanes("+entry(tuesday)+".entries).map(x=>[x.e.title,x.lane,x.count])");assert.ok(out.filter(x=>['DLC','Tapisserie'].includes(x[0])).every(x=>x[2]===2));});
await test('snap by quarters with original 20 minute offset and duration',()=>{const ref="{date:'2027-01-04',start:'10:20',end:'10:40'}";assert.deepEqual(get("v5DropRange("+ref+",'2027-01-05',30,540,1080)"),{date:tuesday,start:'10:50',end:'11:10'});assert.deepEqual(get("v5DropRange("+ref+",'2027-01-05',0,540,1080)"),{date:tuesday,start:'10:20',end:'10:40'});});
await test('move single appointment 30 minutes and retain key',async()=>{responses.push({rows:[{id:'t2',off_version:1}]});assert.equal(await run("v5Move({task:'t2',occ:'2027-01-05',date:'2027-01-05',start:'10:00',end:'11:00'},{date:'2027-01-05',start:'10:30',end:'11:30'})"),true);assert.equal(get("taskSlots(TASKS[1])['2027-01-05']").start,'10:30');});
await test('shared recurrence move confirms; cancel leaves canonical record unchanged',async()=>{allow=false;const n=calls.length;assert.equal(await run("v5Move({task:'t1',occ:'2027-01-04',date:'2027-01-05',start:'14:00',end:'14:30'},{date:'2027-01-04',start:'14:00',end:'14:30'})"),false);assert.equal(calls.length,n);assert.match(confirmations.at(-1),/Hervé, Inès/);allow=true;});
await test('move recurrence across days without duplicate or changing later occurrences',async()=>{responses.push({rows:[{id:'t1',off_version:1}]});assert.equal(await run("v5Move({task:'t1',occ:'2027-01-04',date:'2027-01-05',start:'14:00',end:'14:30'},{date:'2027-01-04',start:'14:00',end:'14:30'})"),true);assert.equal(run("taskOccurrences('2027-01-04',0,0,'ines').filter(e=>e.id==='t1').length"),1);assert.equal(run("taskOccurrences('2027-01-05',1,0,'ines').filter(e=>e.id==='t1').length"),0);assert.equal(run("taskOccurrences('2027-01-11',0,1,'ines').filter(e=>e.id==='t1').length"),1);});
await test('project move updates same slot, people and note',async()=>{responses.push({rows:[{id:'p',off_version:1}]});assert.equal(await run("v5Move({pid:'p',mid:'m',slot:'s',date:'2027-01-05',start:'13:00',end:'14:30'},{date:'2027-01-04',start:'13:00',end:'14:30'})"),true);assert.deepEqual(get('PROJS[0].missions[0].workSlots'),[{id:'s',date:monday,start:'13:00',end:'14:30',people:['ines','herve'],note:'Garder',done:false}]);assert.match(confirmations.at(-1),/Chevauchement : DLC/);});
await test('failed save and stale reference leave data unchanged',async()=>{const before=get('TASKS');responses.push({ok:false,status:500});assert.equal(await run("v5Move({task:'t2',occ:'2027-01-05',date:'2027-01-05',start:'10:30',end:'11:30'},{date:'2027-01-05',start:'11:00',end:'12:00'})"),false);assert.deepEqual(get('TASKS'),before);const n=calls.length;assert.equal(await run("v5Move({task:'t2',occ:'2027-01-05',date:'2027-01-05',start:'10:00',end:'11:00'},{date:'2027-01-05',start:'11:00',end:'12:00'})"),false);assert.equal(calls.length,n);});
await test('completed occurrence cannot be dragged',async()=>{run("TS['t2_2027-01-05']=true");assert.doesNotMatch(run("v5Calendar(["+entry(tuesday)+"],'day')"),/data-v5-ref/);const n=calls.length;assert.equal(await run("v5Move({task:'t2',occ:'2027-01-05',date:'2027-01-05',start:'10:30',end:'11:30'},{date:'2027-01-05',start:'11:00',end:'12:00'})"),false);assert.equal(calls.length,n);});
assert.equal(responses.length,0);
})().catch(e=>{console.error(e);process.exit(1)});
