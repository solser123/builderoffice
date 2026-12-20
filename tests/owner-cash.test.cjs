const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
let ctx={App:{isAdminUser:()=>true},Ledger:{data:null},Funds:{calculate:()=>({start:1000,income:500,out:300,entries:[{amount:-300,date:'2026-04-01',label:'급여'}]})}};
for(let file of ['store','trade-book','tax','owner-cash'])vm.runInNewContext(fs.readFileSync('js/'+file+'.js','utf8'),ctx);
ctx.Store=vm.runInNewContext('Store',ctx);let {Store:s,TaxPlan:t,OwnerCash:c}=ctx;
Object.assign(s,{getPersonnel:()=>[{id:'p',dailyWage:200000}],getMonthlyTonghabDaily:()=>({p:{1:1,total:1}}),getCosts:()=>[{date:'2026-04-01',approvalStatus:'승인',paymentStatus:'미지급',dueDate:'2026-04-10',amount:400}],getBillings:()=>[]});
t.year=2026;ctx.TradeBook.year=2026;
assert.equal(c.compute('2026-04').values[3],s.calcPayroll({dailyPays:[200000],workDays:1}).netPay);
[10,20,30,300,40,50,0].forEach((v,i)=>t.values['4_'+i]=v);
c.month='2026-04';c.overrides[c.month]={0:1000,1:500};c.current=c.compute(c.month);
assert.match(c.summary(),/650원/);ctx.Ledger.data={};c.current=c.compute(c.month);assert.match(c.summary(),/750원/);
c.overrides[c.month].skip=new Set([JSON.stringify(c.current.rows[0])+0]);assert.match(c.summary(),/1,050원/);
ctx.App.isAdminUser=()=>false;assert.equal(c.render(),'');console.log('월말 잔액 검증 통과');

