const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'samjha-test-'));
process.env.DATA_DIR=temp;
const {parseIndianAmount,parseUtterance,parseConfirmationReply,calculatePayroll}=require('./parser');
const {server}=require('./server');
const workers=[
{id:'w1',name:'Sunita',aliases:['सुनीता','सुनिता'],role:'Cook',monthlySalary:9000,paidLeavesPerMonth:2,preferredLang:'mr-IN'},
{id:'w2',name:'Ramesh',role:'Driver',monthlySalary:16500,paidLeavesPerMonth:2,preferredLang:'hi-IN'}
];
async function run(){
  assert.equal(parseIndianAmount('dedh hazaar advance diya'),1500);
  assert.equal(parseIndianAmount('paanch sau bonus'),500);
  assert.equal(parseIndianAmount('gave ₹2,000 advance'),2000);
  assert.equal(parseIndianAmount('dhai hazaar advance'),2500);
  const half=parseUtterance('Sunita subah aayi thi shaam ko nahi aayi',workers);
  assert.equal(half.ok,true);assert.equal(half.actions[0].type,'HALF_LEAVE');assert.equal(half.actions[0].days,.5);
  const compound=parseUtterance('Sunita took leave yesterday and I gave 1500 advance',workers);
  assert.equal(compound.ok,true);assert.equal(compound.actions.length,2);assert.ok(compound.readBacks['mr-IN'].includes('₹1500'));
  assert.equal(parseUtterance('UnknownPerson took leave',workers).ok,false,'unknown worker must never silently map to another worker');
  assert.equal(parseConfirmationReply('Ho barobar aahe'),'CONFIRMED');
  assert.equal(parseConfirmationReply('Haan sahi hai'),'CONFIRMED');
  assert.equal(parseConfirmationReply('Nahi chook aahe'),'DISPUTED');
  assert.equal(parseConfirmationReply('नाही'),'DISPUTED');
  assert.equal(parseConfirmationReply('हो'),'CONFIRMED');
  assert.equal(parseConfirmationReply('I know'),'UNKNOWN','substring no must not accidentally dispute a reply');
  assert.equal(parseConfirmationReply('yesterday'),'UNKNOWN','substring yes must not accidentally confirm a reply');
  assert.equal(parseConfirmationReply('नाही'),'DISPUTED','Indic-script replies must preserve combining marks');
  assert.equal(parseUtterance('Sunitaaa took leave',workers).ok,false,'worker names must match complete tokens, not substrings');
  const ambiguousHindiDate=parseUtterance('सुनीता कल छुट्टी पर थी',workers,new Date('2026-11-29T12:00:00Z'));
  assert.equal(ambiguousHindiDate.ok,false,'ambiguous Hindi kal must not silently choose yesterday or tomorrow');
  const explicitYesterday=parseUtterance('Sunita took leave yesterday',workers,new Date('2026-11-29T12:00:00Z'));
  assert.equal(explicitYesterday.ok,true);assert.equal(explicitYesterday.isoDate,'2026-11-28');
  const payrollEntries=[
    {workerId:'w1',isoDate:'2026-11-03',status:'CONFIRMED',actions:[{type:'FULL_LEAVE',days:3,amount:0}]},
    {workerId:'w1',isoDate:'2026-11-04',status:'CONFIRMED',actions:[{type:'ADVANCE',days:0,amount:1500}]},
    {workerId:'w1',isoDate:'2026-11-05',status:'PENDING',actions:[{type:'ADVANCE',days:0,amount:5000}]},
    {workerId:'w1',isoDate:'2026-10-05',status:'CONFIRMED',actions:[{type:'ADVANCE',days:0,amount:7000}]}
  ];
  const pay=calculatePayroll(workers[0],payrollEntries,'2026-11');
  assert.equal(pay.chargeableLeaveDays,1);assert.equal(pay.leaveDeduction,300);
  assert.equal(pay.advances,1500);assert.equal(pay.netPayable,7200);
  const olderMonth=calculatePayroll(workers[0],payrollEntries,'2026-10');
  assert.equal(olderMonth.advances,7000,'months must be calculated independently');
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const base=`http://127.0.0.1:${server.address().port}`;
  try{
    let response=await fetch(base+'/api/health');assert.equal(response.status,200);assert.equal((await response.json()).mode,'zero-key-local');
    response=await fetch(base+'/');assert.equal(response.status,200);assert.match(await response.text(),/Samjha Hisaab/);
    response=await fetch(base+'/app.js');assert.equal(response.status,200);assert.match(await response.text(),/function createEntry/);
    response=await fetch(base+'/api/workers',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({name:'Asha Test',role:'Cooking and cleaning',monthlySalary:8500,preferredLang:'mr-IN'})});
    assert.equal(response.status,201);const addedWorker=(await response.json()).worker;assert.equal(addedWorker.name,'Asha Test');assert.equal(addedWorker.role,'Cooking and cleaning');
    response=await fetch(base+'/api/workers',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({name:'Asha Test',role:'Cooking',monthlySalary:8500,preferredLang:'mr-IN'})});
    assert.equal(response.status,409,'duplicate worker names must be rejected');
    response=await fetch(base+'/api/workers',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({name:'Invalid',role:'',monthlySalary:-1,preferredLang:'xx'})});
    assert.equal(response.status,422,'invalid worker profiles must be rejected');
    response=await fetch(base+'/api/utterance',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({text:'Sunita took leave yesterday and I gave 1500 advance'})});
    assert.equal(response.status,201);const created=await response.json();assert.equal(created.entry.status,'PENDING');
    response=await fetch(base+'/api/confirm',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({entryId:created.entry.id,replyText:'Ho barobar aahe'})});
    assert.equal(response.status,200);assert.equal((await response.json()).entry.status,'CONFIRMED');
    response=await fetch(base+'/api/confirm',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({entryId:created.entry.id,decision:'DISPUTED'})});
    assert.equal(response.status,409,'resolved entries must not be overwritten');
    response=await fetch(base+'/api/utterance',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({text:'Ramesh took leave today'})});
    assert.equal(response.status,201,'a second worker entry should be accepted');
    response=await fetch(base+'/api/state?period=2026-11');const state=await response.json();
    assert.equal(state.entries.filter(e=>e.status==='PENDING').length,1,'unresolved records must remain pending independently');
    const appSource=fs.readFileSync(path.join(__dirname,'public','app.js'),'utf8');
    assert.match(appSource,/function pendingEntries\(\)/,'UI must collect every pending entry');
    assert.match(appSource,/entries\.map\(entry=>entryCard\(entry,lang2,true\)\)/,'worker view must render all pending entries');
    response=await fetch(base+'/api/state?period=2026-13');assert.equal(response.status,400,'invalid payroll periods must be rejected');
    response=await fetch(base+'/api/utterance',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({text:'x'.repeat(501)})});assert.equal(response.status,422,'oversized utterance text must be rejected');
    const auditBefore=(await (await fetch(base+'/api/audit')).json()).events.length;
    await fetch(base+'/api/health');
    const auditAfter=(await (await fetch(base+'/api/audit')).json()).events.length;
    assert.equal(auditAfter,auditBefore,'reading health must not append duplicate migration events');
    assert.equal(state.auditChainValid,true);assert.equal(state.entries.find(e=>e.id===created.entry.id).status,'CONFIRMED');assert.ok(state.workers.some(w=>w.name==='Asha Test'));assert.equal(state.payrolls.find(p=>p.workerId===addedWorker.id).monthlySalary,8500);
    response=await fetch(base+'/api/utterance',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({text:'Someone took leave'})});
    assert.equal(response.status,422);
    const ledgerPath=path.join(temp,'ledger.json');const deletedEntry=JSON.parse(fs.readFileSync(ledgerPath,'utf8'));
    deletedEntry.entries=deletedEntry.entries.filter(e=>e.id!==created.entry.id);fs.writeFileSync(ledgerPath,JSON.stringify(deletedEntry));
    response=await fetch(base+'/api/health');assert.equal((await response.json()).auditChainValid,false,'deleting a ledger entry must invalidate the audit check');
    const tampered=JSON.parse(fs.readFileSync(ledgerPath,'utf8'));
    tampered.entries.push(created.entry);fs.writeFileSync(ledgerPath,JSON.stringify(tampered));
    tampered.entries[0].actions[0].amount=999999;fs.writeFileSync(ledgerPath,JSON.stringify(tampered));
    response=await fetch(base+'/api/health');const health=await response.json();
    assert.equal(health.auditChainValid,false,'tampering with a stored entry must invalidate the ledger digest');
    const workerTamper=JSON.parse(fs.readFileSync(ledgerPath,'utf8'));workerTamper.entries[0].actions[0].amount=1500;workerTamper.workers.find(w=>w.name==='Asha Test').monthlySalary=1;fs.writeFileSync(ledgerPath,JSON.stringify(workerTamper));
    response=await fetch(base+'/api/health');const workerHealth=await response.json();assert.equal(workerHealth.auditChainValid,false,'tampering with a stored worker profile must invalidate the audit check');
    const deletedWorker=JSON.parse(fs.readFileSync(ledgerPath,'utf8'));deletedWorker.workers=deletedWorker.workers.filter(w=>w.name!=='Asha Test');fs.writeFileSync(ledgerPath,JSON.stringify(deletedWorker));
    response=await fetch(base+'/api/health');assert.equal((await response.json()).auditChainValid,false,'deleting a worker profile must invalidate the audit check');
    console.log('PASS: parser boundaries, multilingual confirmation tokens, ambiguous-date rejection, worker matching, profile validation, month-scoped payroll, multiple pending-entry UI coverage, confirmation immutability, deletion/edit tamper detection, audit chain, period validation, and HTTP flow.');
  }finally{server.close();fs.rmSync(temp,{recursive:true,force:true});}
}
run().catch(error=>{console.error(error);server.close();process.exitCode=1;});
