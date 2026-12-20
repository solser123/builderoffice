// 전용 로컬 에뮬레이터에서만 실행 (Firestore 18767, Storage 19199)
const assert=require('node:assert/strict');
const {initializeApp}=require('firebase/app');
const storage=require('firebase/storage');
const fs=require('node:fs');
const projectId='demo-builderoffice',company='test'+Date.now();
async function client(uid,role){
    const app=initializeApp({projectId,storageBucket:projectId+'.appspot.com'},uid);
    const bucket=storage.getStorage(app);
    storage.connectStorageEmulator(bucket,'127.0.0.1',19199,{mockUserToken:{sub:uid}});
    bucket.maxUploadRetryTime=3000;bucket.maxOperationRetryTime=3000;
    if(role){
        const url='http://127.0.0.1:18767/v1/projects/'+projectId+'/databases/(default)/documents/companies/'+company+'/members/'+uid;
        const res=await fetch(url,{method:'PATCH',headers:{Authorization:'Bearer owner','Content-Type':'application/json'},body:JSON.stringify({fields:{role:{stringValue:role}}})});
        assert.equal(res.status,200);
    }
    return bucket;
}
async function main(){
    const member=await client('employee','worker'),other=await client('visitor'),partner=await client('guest','partner');

    const admin=await client('admin','admin'),owner=await client('owner','owner');
    const anon=storage.getStorage(initializeApp({projectId,storageBucket:projectId+'.appspot.com'},'anon'));
    storage.connectStorageEmulator(anon,'127.0.0.1',19199);
    const token='qr_'+'5'.repeat(48),ref=b=>storage.ref(b,'staffOriginals/'+company+'/'+token+'/files.bin');
    const url='http://127.0.0.1:18767/v1/projects/'+projectId+'/databases/(default)/documents/staffInvites/'+company+'/tickets/'+token;
    const {StaffFiles:v,Registration:r}=new Function(fs.readFileSync('js/registration.js','utf8')+';'+fs.readFileSync('js/staff-files.js','utf8')+';return {StaffFiles,Registration}')();
    const key=r.encode(crypto.getRandomValues(new Uint8Array(32)));
    const files=[new File(['example1'],'a.jpg'),new File(['example2'],'b.pdf')];
    const blob=await v.pack(files,key,company+'/'+token);
    const upload=()=>storage.uploadBytes(ref(anon),new Uint8Array(bytes),{contentType:'application/octet-stream'});
    const bytes=await blob.arrayBuffer();
    assert.equal((await v.unpack(bytes,key,company+'/'+token))[1].data.size,8);
    await assert.rejects(v.unpack(bytes,key,'different'));
    console.log('암호화 및 복원 통과');
    const denied=p=>assert.rejects(p,e=>e.code==='storage/unauthorized'||e.code==='storage/unauthenticated');
    await denied(upload());
    const result=await fetch(url,{method:'PATCH',headers:{Authorization:'Bearer owner','Content-Type':'application/json'},body:JSON.stringify({fields:{expires:{timestampValue:new Date(Date.now()+60000).toISOString()}}})});
    assert(result.ok);await upload();await denied(upload());
    for(const b of [anon,member,other,partner])await denied(storage.getBytes(ref(b)));
    for(const b of [admin,owner]){
        const decoded=await v.unpack(await storage.getBytes(ref(b)),key,company+'/'+token);
        assert.equal(await decoded[0].data.text(),'example1');assert.equal(await decoded[1].data.text(),'example2');
    }
    await storage.deleteObject(ref(admin));console.log('직원 첨부 보관·권한·삭제 통과');
}
main().catch(e=>{console.error(e.message);process.exitCode=1});
