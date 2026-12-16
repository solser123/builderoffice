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
    const FB={storageRef:p=>storage.ref(member,p),uploadBytes:storage.uploadBytes};
    const photos=new Function('DB','FB',fs.readFileSync(__dirname+'/../js/photos.js','utf8')+';return Photos')({_companyId:company},FB);
    const denied=p=>assert.rejects(p,e=>e.code==='storage/unauthorized');
    for(const file of [new File(['PK\u0003\u0004[Content_Types].xml xl/workbook.xml'],'검토용.xlsx'),new File([new Uint8Array([208,207,17,224,161,177,26,225])],'검토용.xls')]){
        const item={};await photos.uploadExcel(item,file,'documents');
        const ref=storage.ref(member,item.path);
        const meta=await storage.getMetadata(ref);
        assert.equal(meta.contentType,photos.excelType(file.name));
        assert(meta.contentDisposition.includes(encodeURIComponent(file.name)));
        assert.deepEqual(new Uint8Array(await storage.getBytes(ref)),new Uint8Array(await file.arrayBuffer()));
        await storage.getDownloadURL(storage.ref(partner,item.path));
        await denied(storage.getDownloadURL(storage.ref(other,item.path)));
        await denied(storage.uploadBytes(storage.ref(partner,item.path.replace(/[a-f0-9-]{36}/,crypto.randomUUID())),file,{contentType:meta.contentType}));
        await denied(storage.uploadBytes(ref,file,{contentType:meta.contentType}));
    }
    const path='companies/'+company+'/documents/photo.jpg';
    await storage.uploadBytes(storage.ref(member,path),new Uint8Array([255,216,255,217]),{contentType:'image/jpeg'});
    await storage.getDownloadURL(storage.ref(member,path));
    await denied(storage.getDownloadURL(storage.ref(other,path)));
    await denied(storage.listAll(storage.ref(other,'companies/'+company)));
    await assert.rejects(photos.uploadExcel({},new File(['text'],'not.xlsx'),'documents'));
    await assert.rejects(photos.uploadExcel({},{size:20971520,name:'large.xls'},'documents'));
    console.log('Excel upload, bytes, file names, access and size checks passed');
}
main().catch(e=>{console.error(e.stack);process.exitCode=1});
