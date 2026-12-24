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
console.log('원가·공수·출고·검수·기성 대조 및 출력 이스케이프 검사 통과');
