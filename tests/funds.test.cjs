const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ctx = vm.createContext({window:{addEventListener(){}}, App:{isAdminUser:()=>true}, Store:{
    getCosts:()=>['홀딩','미지급','지급완료'].map((paymentStatus,id)=>({id,approvalStatus:'승인',paymentStatus,amount:100})),
    getBillings:()=>[{id:1,billAmount:800,paidAmount:200},{id:2,billAmount:200,paidAmount:200}]
}});
for (const file of ['funds','ledger']) vm.runInContext(fs.readFileSync(__dirname+'/../js/'+file+'.js','utf8'),ctx);
const {Funds, Ledger}=ctx;
const header={B:'승인번호',O:'합계금액',AO:'잔액'};
const row={A:'2026-01-01',B:'a',O:500,AJ:100,AK:100,AO:300};
Ledger.data=Ledger.extract({2:header,3:row,4:{...row,B:'b',AO:-100,AJ:500},5:{...row,B:'c',AJ:'1/5 100'},6:{...row,B:'d'},7:{...row,B:'d'}},{1:{D:'예상금액'}});
assert.deepEqual(Array.from(Ledger.data.list,r=>r.status),['open','minus','check','check','check']);
Ledger.plan={3:{site:'A',date:'2026-02-28'},4:{date:'2026-02-28'}};
assert.deepEqual(Array.from(Funds.collect('2026-02'),x=>x.amount),[-100,600]);
assert.equal(Funds.calculate('2026-01').out,0);
assert.equal(Funds.calculate('2026-02').balance,null);
Funds.opening['2026-02']=0;
Funds.items=[{site:'A',amount:200,date:'2026-02-01'},{site:'B',amount:-150,date:'2026-02-12'}];
const result=Funds.calculate('2026-02');
assert.equal(result.out,450);
assert.equal(result.first,'2026-02-28');
assert.equal(result.low,-250);
assert.equal(result.balance,-250);
assert.equal(result.sites.get('A')[1],300);
assert.equal(Funds.dateOK('2026-02-29'),false);
assert.equal(Funds.dateOK('2028-02-29'),true);
console.log('중앙 경리 회귀 검사 통과');
