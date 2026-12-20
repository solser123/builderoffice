// 로컬 Firestore 에뮬레이터 전용. 실제 회사 자료를 사용하지 않는다.
const assert = require('node:assert/strict');
const {initializeApp} = require('firebase/app');
const f = require('firebase/firestore');
const fs = require('node:fs');
const projectId='demo-builderoffice', port=18766;
const company='qa'+Date.now(), digest='a'.repeat(64);
const roles=['owner','admin','worker','siteManager','partner','other','anon'];
function client(uid){
    const db=f.getFirestore(initializeApp({projectId},uid));
    f.connectFirestoreEmulator(db,'127.0.0.1',port,uid==='anon'?{}:{mockUserToken:{sub:uid}});
    return db;
}
const clients=Object.fromEntries(roles.map(uid=>[uid,client(uid)]));
const ref=uid=>f.doc(clients[uid],'financeCompanies',company,'plans',digest);
const body=(editor,revision)=>({editor,revision,updatedAt:f.serverTimestamp(),payload:'{}'});
const denied=p=>assert.rejects(p,e=>e.code==='permission-denied');
f.setLogLevel('silent');
async function main(){
    for(const uid of roles.slice(0,-1)){
        const org=uid==='other'?company+'B':company;
        const url='http://127.0.0.1:'+port+'/v1/projects/'+projectId+'/databases/(default)/documents/companies/'+org+'/members/'+uid;
        const response=await fetch(url,{method:'PATCH',headers:{Authorization:'Bearer owner','Content-Type':'application/json'},body:JSON.stringify({fields:{role:{stringValue:uid==='other'?'owner':uid}}})});
        assert.equal(response.status,200,await response.text());
    }
    const token='qr_'+'3'.repeat(48);
    const ticket=(u,c=company,id=token)=>f.doc(clients[u],'staffInvites',c,'tickets',id);
    const doc=(u,kind='personnel',c=company,id=token)=>f.doc(clients[u],'companies',c,kind,id);
    const issue=(u,id=token,delay=120000)=>f.setDoc(ticket(u,company,id),{expires:f.Timestamp.fromMillis(Date.now()+delay)});
    const submit=(c=company,extra={},id=token,partial=false,detail={})=>{
        const b=f.writeBatch(clients.anon);
        b.set(doc('anon','personnel',c,id),{id,name:'가상직원',jobType:'철근공',status:'활성',regType:'quick',createdAt:new Date().toISOString(),...extra});
        if(!partial)b.set(doc('anon','personnelPrivate',c,id),{id,qrPhone:'01000000000',address:'가상시 1',...detail});
        b.delete(ticket('anon',c,id));return b.commit();
    };
    for(const u of ['worker','anon','other'])await denied(issue(u));
    await denied(submit());
    await issue('admin');
    await denied(f.getDocFromServer(ticket('anon')));
    await denied(submit(company+'B'));
    await denied(submit(company,{role:'owner'}));
    await denied(submit(company,{name:'<b>'}));
    await denied(submit(company,{},token,true));
    const key=u=>f.doc(clients[u],'staffInvites',company,'keys',token);
    await denied(f.setDoc(key('anon'),{secret:'a'.repeat(43)}));
    await f.setDoc(key('owner'),{secret:'a'.repeat(43)});
    for(const u of ['worker','other','anon','partner','siteManager'])await denied(f.getDocFromServer(key(u)));
    const envelope='a'.repeat(16)+'.'+'b'.repeat(50);
    await denied(submit(company,{},token,false,{residentId:'test'}));
    await denied(submit(company,{},token,false,{dailyWage:500000}));
    await denied(submit(company,{},token,false,{qrEnvelope:'bad'}));
    await submit(company,{},token,false,{qrEnvelope:envelope});
    assert.equal((await f.getDocFromServer(doc('admin','personnelPrivate'))).data().qrEnvelope,envelope);
    await denied(submit(company,{name:'다른이름'}));
    await denied(f.getDocFromServer(doc('anon')));
    await denied(f.getDocFromServer(doc('worker','personnelPrivate')));
    await denied(f.getDocFromServer(doc('other')));
    assert.equal((await f.getDocFromServer(doc('worker'))).data().name,'가상직원');
    assert.equal((await f.getDocFromServer(doc('admin','personnelPrivate'))).data().qrPhone,'01000000000');
    const expired='qr_'+'4'.repeat(48);
    await issue('owner',expired,1500);
    await new Promise(r=>setTimeout(r,1750));
    await denied(submit(company,{},expired));
    const cancelled='qr_'+'5'.repeat(48);
    await issue('owner',cancelled);
    await f.deleteDoc(ticket('owner',company,cancelled));
    await denied(submit(company,{},cancelled));
    console.log('QR 등록·권한·재사용·만료·취소 검사 통과');
}
main().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>Promise.all(Object.values(clients).map(db=>f.terminate(db))));
