const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
let ctx={App:{isAdminUser:()=>true},Ledger:{data:null},Funds:{calculate:()=>({start:1000,income:500,out:300,entries:[{amount:-300,date:'2026-04-01',label:'급여'}]})}};
for(let file of ['store','trade-book','tax','owner-cash'])vm.runInNewContext(fs.readFileSync('js/'+file+'.js','utf8'),ctx);
ctx.Store=vm.runInNewContext('Store',ctx);let {Store:s,TaxPlan:t,OwnerCash:c}=ctx;
Object.assign(s,{getSites:()=>[],getMonthlyTonghabGongsu:()=>({}),getPersonnel:()=>[{id:'p',dailyWage:200000}],getMonthlyTonghabDaily:()=>({p:{1:1,total:1}}),getCosts:()=>[{date:'2026-04-01',approvalStatus:'승인',paymentStatus:'미지급',dueDate:'2026-04-10',amount:400}],getBillings:()=>[]});
t.year=2026;ctx.TradeBook.year=2026;
assert.equal(c.compute('2026-04').values[3],s.calcPayroll({dailyPays:[200000],workDays:1}).netPay);
[10,20,30,300,40,50,0].forEach((v,i)=>t.values['4_'+i]=v);
c.month='2026-04';c.overrides[c.month]={0:1000,1:500};c.current=c.compute(c.month);
assert.match(c.summary(),/650원/);assert.equal(ctx.ExpenseSheet.data().total,850);ctx.Ledger.data={};c.current=c.compute(c.month);assert.match(c.summary(),/750원/);assert.equal(ctx.ExpenseSheet.data().total,750);
c.overrides[c.month].skip=new Set([JSON.stringify(c.current.rows[0])+0]);assert.match(c.summary(),/1,050원/);assert.equal(ctx.ExpenseSheet.data().total,450);
ctx.App.isAdminUser=()=>false;assert.equal(c.render(),'');console.log('월말 잔액 검증 통과');

const group=ctx.ExpenseSheet.breakdown([
    {i:2,site:'본사',note:'대출 이자',amount:30},
    {i:2,site:'현장 A',note:'은행 이자',amount:5},
    {i:2,site:'본사',note:'대출 원금',amount:100},
    {i:2,site:'본사',note:'대출 원리금',amount:50},
    {i:3,amount:101,parts:[{site:'현장 A',units:1},{site:'현장 B',units:1}]}
]);
assert.equal(group.all.reduce((n,r)=>n+r.amount,0),286);
assert.equal(group.bySite.get('본사').reduce((n,r)=>n+r.amount,0),180);
assert.equal(group.byKind.get('은행 이자')[0].amount,5);
assert.equal(group.byKind.get('대출 이자')[0].amount,30);
assert.equal(group.byKind.get('원리금 미분리')[0].amount,50);
