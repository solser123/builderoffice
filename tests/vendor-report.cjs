const assert=require('node:assert/strict'),fs=require('fs');
const V=Function(['operation-book','operations-audit','vendor-report'].map(k=>fs.readFileSync(__dirname+'/../js/'+k+'.js','utf8')).join('\n')+';return VendorReport')();
const day='2026-12-10';
const job={id:'a',client:'x',number:'042',line:1,title:'납품',type:'제작',unit:'개',qty:100,sales:9000000,start:'2026-11-05',events:[
 {kind:'출하',qty:60,date:day,deliveryValue:5400000},{kind:'반품',qty:10,date:'2027-01-02',deliveryValue:900000},
 {kind:'명세서',amount:5400000,date:day},{kind:'원가',category:'외주',amount:150,voided:true,date:day},
 ...['노무','재료','도금비','운송비','장비'].map((category,i)=>({kind:'원가',category,amount:[1500000,1100000,300000,150000,50000][i],date:day}))
]};
const other={...job,id:'b',client:'y',events:[{kind:'출하',qty:10,date:day}]};
const book={clients:[{id:'x',name:'업체A'},{id:'y',name:'업체B'}],jobs:[job,other]};
const bills=[{jobId:'a',billDate:day,billAmount:4800000,payments:[{date:day,amount:3000000},{date:'2027-01-09',amount:1800000}]},
{jobId:'a',billDate:'',billAmount:5000000,payments:[]}];
const calc=(m,mode,id)=>V.build(book,bills,m,mode,id,b=>b.payments);
let {total,rows}=calc('2026-12',false,'');
assert.equal(rows.length,2);assert.equal(total.estimated,1);assert.equal(total.delivery,6300000);
const x=calc('2026-12',true,'x').total;
assert.deepEqual([x.delivery,x.bill,x.paid,x.due,x.cost,x.net,x.after],[5400000,4800000,3000000,1800000,3100000,2300000,-100000]);
assert.deepEqual([x.labor,x.material,x.plating,x.shipping,x.other],[1500000,1100000,300000,150000,50000]);
const jan=calc('2027-01',true,'x').total;
assert.deepEqual([jan.delivery,jan.paid,jan.bill,jan.due,jan.after],[-900000,1800000,0,0,1800000]);
assert.equal(calc('2027-01',false,'x').total.net,1400000);
other.sales='';assert.equal(calc('2026-12',true,'').total.net,null);
bills[0].payments[0].date='';assert.equal(calc('2026-12',false,'x').total.after,null);
console.log('업체별 수지 · 분할 입금 · 반품 · 이월 · 누락 · 업체 격리 통과');
