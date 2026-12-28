const assert=require('node:assert/strict'),fs=require('node:fs');
const audit=Function(fs.readFileSync(__dirname+'/../js/operations-audit.js','utf8')+'\nreturn OperationsAudit')();
const date='2026-12-08',work='p__s__'+date;
const first={id:'j1',number:'A',title:'<script>',line:'01',contract:'ct',site:'s',events:[
    {kind:'검수',qty:3,date},{kind:'명세서',id:'doc',date},
    {costId:'c',amount:600,date},{costId:'c',amount:1000,date,voided:'취소'},
    {allocation:'work:'+work,price:200,units:0.1,sourceUnits:0.3,date},
    {allocation:'stock:m',price:20,units:1,date}
]};
const second={id:'j2',site:'s',number:'B',events:[{costId:'c',amount:400,date},{allocation:'work:'+work,price:200,units:0.2,date}]};
const book={jobs:[first,second]},bill={jobId:'j1',contractId:'ct',sourceEvent:'doc',billDate:date,jobQty:3,billAmount:200};
const data={costs:[{id:'c',name:'<img>',approvalStatus:'승인',amount:1000}],work:{[work]:0.3},people:[{id:'p',dailyWage:200}],
    logs:[{id:'m',type:'out',materialId:'x',quantity:1,date}],materials:[{id:'x',unitPrice:20}],
    contracts:[{id:'ct',siteId:'s'}],sites:[{id:'s'}],bills:[bill]};
const original=JSON.stringify({data,book});
const codes=patch=>audit.check(book,{...data,...patch}).map(r=>r.code);
assert.deepEqual(codes({}),[]);
assert.deepEqual(codes({costs:[]}),['costMissing']);
assert.deepEqual(codes({costs:[{...data.costs[0],amount:1500}]}),['costPartial']);
assert.deepEqual(codes({costs:[{...data.costs[0],amount:999}]}),['costOver']);
assert.deepEqual(codes({work:{[work]:0.2}}),['unitsOver']);
assert.deepEqual(codes({work:{[work]:1}}),['unitsChanged']);
assert.deepEqual(codes({logs:[]}),['sourceMissing']);
assert.deepEqual(codes({materials:[{id:'x',unitPrice:19}]}),['priceDiff']);
assert.deepEqual(codes({contracts:[]}),['contractMissing']);
assert.deepEqual(codes({bills:[bill,bill]}),['invoiceRepeated','billOver']);
assert.deepEqual(codes({bills:[{...bill,billDate:'2026-11-01'}]}),['billOver']);
assert.deepEqual(codes({bills:[{...bill,sourceEvent:'none',contractId:'x',paidAmount:300}]}),['contractMismatch','invoiceMissing','overpaid']);
const html=audit.render(book,{getCosts:()=>[{...data.costs[0],amount:1500}],getSiteGongsuData:()=>data.work,
    getMaterialLogs:()=>data.logs,getMaterials:()=>data.materials,getPersonnel:()=>data.people,getContracts:()=>data.contracts,
    getBillings:()=>data.bills,getSites:()=>data.sites,escapeHtml:s=>s.replaceAll('<','&lt;').replaceAll('>','&gt;')});
assert.doesNotMatch(html,/<img|<script/);assert.match(html,/500원/);
assert.equal(JSON.stringify({data,book}),original);
const made={type:'제작',number:'PF',line:'1',events:[]};
const ship={kind:'출하',qty:1},returned={kind:'반품',qty:1};
const costs=(...cats)=>cats.map(category=>({kind:'원가',category,amount:100}));
assert.deepEqual(audit.missingCosts(made),['인건비','자재비']);
assert.deepEqual(audit.missingCosts({...made,type:'공사',events:[ship]}),[]);
assert.deepEqual(audit.missingCosts({...made,plater:'도금사',events:[ship,returned]}),['인건비','자재비','도금비','운송비']);
assert.deepEqual(audit.missingCosts({...made,inDay:date,events:[{...ship,voided:'취소'},...costs('노무','재료')]}),['도금비']);
assert.deepEqual(audit.missingCosts({...made,outDay:date,events:[ship,...costs('노무','재료','운송비','도금비')]}),[]);
assert.deepEqual(audit.missingCosts({...made,inDay:date,events:[ship,...costs('노무','재료','운송','도금')]}),[]);
const review=audit.check({jobs:[{...made,events:[ship,{category:'노무',amount:0},{category:'재료',amount:100,voided:'취소'}]}]},{});
assert.equal(review.length,1);
assert.equal(review[0].code,'unallocatedCosts');
assert.match(review[0].detail,/인건비.*자재비.*운송비.*무상.*미발생/);
console.log('원가·공수·출고·검수·기성 대조 및 출력 이스케이프 검사 통과');
