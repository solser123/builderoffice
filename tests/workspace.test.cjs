const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const XLSX=require('../js/import-lib/xlsx.full.min.js');
const data={'p__s__2026-12-04':1};
const ctx={URL,document:{baseURI:"http://localhost/"},TextDecoder,window:{XLSX},XLSX,Store:{
    getPersonnel:()=>['김가상','이중복','이중복'].map(name=>({id:'p',name,status:'활성'})),
    getSiteGongsuData:()=>data
}};
for(const mod of ['tax','timesheet'])vm.runInNewContext(fs.readFileSync(__dirname+'/../js/'+mod+'.js','utf8'),ctx);
const {TaxPlan:t,TimeSheet:g}=ctx;
assert.match(t.result(),/미확정/);
t.values={base:3e8,credit:3e6,paid:15e6};
assert.match(t.result(),/22,000,000/);
assert.equal(t.tax(2e8),2e7);
assert.equal(t.tax(2e10),3980000000);
assert.equal(t.tax(3e11),65580000000);
assert.match(t.render(),/4분기/);
g.session={year:2026,month:12,site:'s',prefix:'2026-12-'};
assert.equal(g.date('2026년 12월 3일'),'2026-12-03');
assert.equal(g.date('2026-02-29'),'');
assert.throws(()=>g.parse([['2026년 11월']]));
assert.equal(g.review('1 김가상 1\n1 김가상 1\n2 이중복 1\n3 김가상\n4 김가상 1\n11/2 김가상 1').filter(r=>!r.message).length,0);
(async()=>{
    const book=XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book,XLSX.utils.aoa_to_sheet([['성명','일자','공수'],['김가상',Date.UTC(2026,11,1)/86400000+25569,1]]));
    for(const [name,buf] of [['a.xlsx',XLSX.write(book,{type:'buffer',bookType:'xlsx'})],['b.csv',Buffer.from('공수표,,,2026년 12월\nNo.,성 명,직종,01,02,계\n1,김가상,반장,1,,1')]]){
        const result=await g.extract({type:'',name,arrayBuffer:async()=>buf},g.session);
        assert.equal(result,'2026-12-01\t김가상\t1');
        assert.equal(g.review(result)[0].message,'');
    }
    console.log('세액·공수·Excel·CSV 검사 통과');
})();

