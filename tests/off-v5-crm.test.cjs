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


run(`PARTS=[{id:'p1',name:'École 1',cat:'Sou des Écoles',pipeline:'actif',interactions:[{type:'location',date:'2026-01-01'}],lastcontact:'2026-01-01'},{id:'p2',name:'École 2',cat:'Sou des Écoles',pipeline:'prospect',interactions:[{type:'email',topic:'location',status:'echange_a_qualifier',date:'2026-01-02'}],lastcontact:'2026-01-02'},{id:'p3',name:'Crèche',cat:'Crèche',pipeline:'prospect',interactions:[]}];TFILT='Sou des Écoles';CSEARCH='';CRMITFILT='location';CRM_PERIOD='all';CRM_TOPIC='all';CRM_PIPE='all';`);
assert.deepEqual(get('PARTS.filter(crmMatches).map(p=>p.id)'),['p1']);
run("CRMITFILT='all';CRM_TOPIC='location'");assert.deepEqual(get('PARTS.filter(crmMatches).map(p=>p.id)'),['p1','p2']);
run("TFILT='all';CRM_TOPIC='all';CRM_PERIOD='never'");assert.deepEqual(get('PARTS.filter(crmMatches).map(p=>p.id)'),['p3']);
run("CRM_SEL.add('p1');CRM_SEL.add('p1')");assert.equal(run('crmCurrentTargets().length'),1);assert.equal(calls.length,0);
assert.equal(run("crmHeaders('off_partenaires').Authorization"),run("API_HEADERS.Authorization"));
run("CRM_SESSION={access_token:'test-token'}");assert.equal(run("crmHeaders('off_partenaires').Authorization"),'Bearer test-token');assert.equal(run("crmHeaders('off_taches').Authorization"),run("API_HEADERS.Authorization"));
assert.equal(run("crmConfirmed({status:'echange_a_qualifier'})"),false);
console.log('PASS CRM V5 targeting, actual vs requested, deduplication and isolated authorization');
