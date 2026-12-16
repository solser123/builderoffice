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
    await denied(f.setDoc(ref('admin'),body('owner',1)));
    await denied(f.setDoc(ref('owner'),body('owner',2)));
    await f.setDoc(ref('owner'),body('owner',1));
    for(const uid of roles.slice(2)){
        await denied(f.getDocFromServer(ref(uid)));
        await denied(f.setDoc(ref(uid),body(uid,2)));
    }
    await denied(f.getDocs(f.collection(clients.owner,'financeCompanies',company,'plans')));
    await denied(f.deleteDoc(ref('owner')));
    await denied(f.setDoc(ref('admin'),body('admin',1)));
    await denied(f.setDoc(ref('admin'),{...body('admin',2),extra:true}));
    await f.setDoc(ref('admin'),body('admin',2));
    const ctx=({TextEncoder,document:{getElementById:()=>true},
        App:{isAdminUser:()=>true,currentUser:{companyId:company,id:'owner'}},
        FB:{doc:(...args)=>f.doc(clients.owner,...args),transaction:cb=>f.runTransaction(clients.owner,cb),
            getCurrentUser:()=>({uid:'owner'}),serverTimestamp:f.serverTimestamp},
        Ledger:{data:{},refresh(){}}, Funds:{signature:async()=>digest,snapshot:()=>'{}',applyPlan:()=>true}});
    ctx.FinanceCloud=new Function('App','FB','Ledger','Funds','document',fs.readFileSync(__dirname+'/../js/finance-cloud.js','utf8')+';return FinanceCloud')(ctx.App,ctx.FB,ctx.Ledger,ctx.Funds,ctx.document);
    const cloud=ctx.FinanceCloud;
    await cloud.sync(true);assert.match(cloud.message,/다른 버전/);
    await cloud.sync(false);assert.equal(cloud.revision,2);
    await cloud.sync(true);assert.equal(cloud.revision,3);
    await f.setDoc(ref('admin'),body('admin',4));
    await cloud.sync(true);assert.match(cloud.message,/다른 버전/);
    assert.equal((await f.getDocFromServer(ref('owner'))).data().revision,4);
    console.log('회사 격리, 역할, 문서 검증, 저장 및 동시 수정 검사 통과');
}
main().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>Promise.all(Object.values(clients).map(db=>f.terminate(db))));
