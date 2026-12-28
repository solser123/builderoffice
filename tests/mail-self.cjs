const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {sendOnce}=require('../mail-collector/self-test.cjs');
(async()=>{
    const dir=fs.mkdtempSync(path.join(require('os').tmpdir(),'bo-test-'));
    try{
        const pdf=Buffer.from('%PDF-test'),testFile=path.join(dir,'example.pdf');
        fs.writeFileSync(testFile,pdf);
        const cfg={testFile,mail:'demo@naver.com',expectedMail:'demo@naver.com',folder:'INBOX',company:'test',expectedCompany:'test',
            testHash:require('crypto').createHash('sha256').update(pdf).digest('hex'),report:path.join(dir,'test.json')};
        let sent=0;
        const transport=opts=>({verify:async()=>assert(opts.requireTLS),sendMail:async m=>{
            assert.equal(m.from,m.to);assert.equal(m.to,cfg.mail);assert.deepEqual(m.attachments[0].content,pdf);
            sent++;return {accepted:[cfg.mail]};
        }});
        await assert.rejects(sendOnce({...cfg,mail:'other@naver.com'},transport));
        await assert.rejects(sendOnce({...cfg,testHash:'bad'},transport));
        await sendOnce(cfg,transport);await sendOnce(cfg,transport);
        assert.equal(sent,1);console.log('모의 발송 · 계정과 첨부 검증 및 중복 방지 통과');
    }finally{for(const f of fs.readdirSync(dir))fs.unlinkSync(path.join(dir,f));fs.rmdirSync(dir);}
})();
