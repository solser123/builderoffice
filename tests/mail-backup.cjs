const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {zipSync}=require('../js/import-lib/fflate.min.js');
const {scan}=require('../mail-collector/backup.cjs'),{processMail}=require('../mail-collector/collect.cjs');
const mail=(subject,id)=>Buffer.from(['Subject: =?UTF-8?B?'+Buffer.from(subject).toString('base64')+'?=','MIME-Version: 1.0','Content-Type: application/pdf','Content-Disposition: attachment; filename="bill.pdf"','','%PDF-1.4 demo'+id].join('\r\n'));
(async()=>{
    const dir=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'bo-proof-'));
    const seen=new Map(),saved=new Map();
    const run=()=>scan(dir,seen,processMail,async(id,b,m)=>!saved.has(id)&&!!saved.set(id,m.category));
    try{
        fs.writeFileSync(path.join(dir,'a.eml'),mail('매입 세금계산서',1));
        fs.writeFileSync(path.join(dir,'b.zip'),zipSync({'1.eml':mail('매입 세금계산서',1),'2.eml':mail('매출 자료',2),'3.eml':mail('매입 매출 거래명세서',3),'4.eml':mail('휴가',4),'5.html':mail('매입',5)}));
        assert.deepEqual(await run(),{read:5,added:3,failed:0,skipped:0});
        assert.deepEqual([...saved.values()],['매입 · 세금계산서','매출 · 자료','거래명세서']);
        assert.equal((await run()).read,0);
        fs.writeFileSync(path.join(dir,'bad.zip'),'bad');
        assert.equal((await run()).failed,1);
        console.log('EML, ZIP, duplicate, ambiguous, unrelated, corrupt passed');
    }finally{for(const f of fs.readdirSync(dir))fs.unlinkSync(path.join(dir,f));fs.rmdirSync(dir);}
})();
