const assert=require('node:assert/strict');
const {poll,sinceKorea}=require('../mail-collector/collect.cjs');
const fetched=[];
class FakeMailbox{
    constructor(opts){assert.equal(opts.host,'imap.naver.com');assert.equal(opts.secure,true);}
    on(){}
    async connect(){}
    async mailboxOpen(name,opts){assert.equal(name,'경리');assert(opts.readOnly);return {readOnly:true,uidNext:4,uidValidity:1};}
    async search(query){assert.equal(query.uid,'1:3');return [1,2,3];}
    async fetchAll(range,query,opts){
        assert.equal(range,'1,2,3');
        return Promise.all(range.split(',').map(async id=>({uid:+id,...await this.fetchOne(id,query,opts)})));
    }
    async fetchOne(id,query,opts){
        assert(opts.uid);
        if(!query.source)return {envelope:{subject:id==='1'?'전자세금계산서':'공지사항'},size:400,bodyStructure:id==='2'?{childNodes:[{dispositionParameters:{filename:'거래명세서.pdf'}}]}:{}};
        fetched.push(id);
        return {source:Buffer.from(['Subject: =?UTF-8?B?'+Buffer.from(id==='1'?'전자세금계산서':'거래명세서').toString('base64')+'?=','MIME-Version: 1.0','Content-Type: application/pdf','Content-Disposition: attachment; filename="bill.pdf"','','%PDF-1.4 demo'+id].join('\r\n'))};
    }
    async logout(){}
}
(async()=>{
    assert.equal(sinceKorea(new Date('2026-12-27T15:00Z')).toISOString().slice(0,10),'2026-09-28');
    assert.equal(sinceKorea(new Date('2024-05-31T00:00Z')).toISOString().slice(0,10),'2024-02-29');
    const state={},saved=[];
    for(let i=0;i<2;i++)await poll({folder:'경리'},async(id,b,x)=>{saved.push(x.category);return true;},state,FakeMailbox);
    assert.deepEqual(fetched,['1','2']);assert.deepEqual(saved,['세금계산서','거래명세서']);assert.equal(state.uid,3);
    console.log('읽기 전용·대상만 본문 조회·재조회 방지 통과');
})();
