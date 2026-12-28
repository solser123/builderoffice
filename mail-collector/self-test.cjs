const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
async function sendOnce(cfg,create=require('nodemailer').createTransport){
    if(!cfg.testFile||cfg.backup)return;
    if(cfg.mail!==cfg.expectedMail||cfg.folder!=='INBOX'||cfg.company!==cfg.expectedCompany)throw Error('profile mismatch');
    const bytes=fs.readFileSync(cfg.testFile);
    const id=crypto.createHash('sha256').update(bytes).digest('hex');
    if(id!==cfg.testHash||bytes.length>1000000||!bytes.toString('ascii',0,5).startsWith('%PDF-'))throw Error('test pdf');
    const marker=path.join(path.dirname(cfg.report),'test-'+id+'.json');
    if(fs.existsSync(marker))return;
    const smtp=create({host:'smtp.naver.com',port:587,secure:false,requireTLS:true,
        auth:{user:cfg.mail,pass:cfg.appPassword},logger:false,disableFileAccess:true,disableUrlAccess:true});
    await smtp.verify();
    fs.writeFileSync(marker,JSON.stringify({status:'attempted'}),{flag:'wx'});
    const info=await smtp.sendMail({from:cfg.mail,to:cfg.mail,subject:'[빌더오피스 테스트] 거래명세서 110,000원 · 장부 반영 금지',
        text:'메일 수집 점검용 가상 거래명세서입니다. 실제 청구나 지급 대상이 아닙니다.',
        attachments:[{filename:'메일테스트_거래명세서.pdf',content:bytes,contentType:'application/pdf'}]});
    if(!info.accepted.includes(cfg.mail))throw Error('not accepted');
    fs.writeFileSync(marker,JSON.stringify({status:'accepted',at:new Date().toISOString()}));
    console.log('거래명세서 테스트 메일 1건 발송 접수');
}
module.exports={sendOnce};
