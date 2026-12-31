const assert=require('node:assert/strict'),{initializeApp}=require('firebase/app'),f=require('firebase/firestore'),s=require('firebase/storage');
const {processMail,uploader}=require('../mail-collector/collect.cjs');
const projectId='demo-builderoffice',c='forms'+Date.now(),all={};
f.setLogLevel('silent');
async function client(role){
    const app=initializeApp({projectId,storageBucket:projectId+'.appspot.com'},role);
    const store=f.getFirestore(app),bucket=s.getStorage(app),opt={mockUserToken:{sub:role}};
    f.connectFirestoreEmulator(store,'127.0.0.1',18767,opt);
    s.connectStorageEmulator(bucket,'127.0.0.1',19199,opt);
    const url='http://127.0.0.1:18767/v1/projects/'+projectId+'/databases/(default)/documents/companies/'+(role==='other'?c+'2':c)+'/members/'+role;
    assert((await fetch(url,{method:'PATCH',headers:{Authorization:'Bearer owner','Content-Type':'application/json'},body:JSON.stringify({fields:{role:{stringValue:role==='other'?'admin':role}}})})).ok);
    all[role]={store,bucket};
}
const raw=subject=>Buffer.from(['From: demo@example.org','Subject: =?UTF-8?B?'+Buffer.from(subject).toString('base64')+'?=','MIME-Version: 1.0','Content-Type: multipart/mixed; boundary=test','','--test','Content-Type: application/xml','Content-Disposition: attachment; filename="bill.xml"','Content-Transfer-Encoding: base64','',Buffer.from('<TaxInvoice><Name>'+subject+'</Name><TaxInvoiceTradeSettlement><SpecifiedMonetarySummation><ChargeTotalAmount>100</ChargeTotalAmount><TaxTotalAmount>10</TaxTotalAmount><GrandTotalAmount>110</GrandTotalAmount></SpecifiedMonetarySummation></TaxInvoiceTradeSettlement></TaxInvoice>').toString('base64'),'--test--',''].join('\r\n'));
const deny=p=>assert.rejects(p,e=>['permission-denied','storage/unauthorized'].includes(e.code));
(async()=>{
    for(const role of ['admin','worker','other'])await client(role);
    const store=all.admin.store,bucket=all.admin.bucket,save=uploader(store,bucket,c);
    const book=db=>f.doc(db,'operationBooks',c,'registers','main');
    const version=revision=>({revision,editor:'admin',updatedAt:f.serverTimestamp(),payload:'{}'});
    await f.setDoc(book(store),version(1));
    await deny(f.getDocFromServer(book(all.worker.store)));
    await deny(f.getDocFromServer(book(all.other.store)));
    await deny(f.setDoc(book(all.worker.store),{...version(2),editor:'worker'}));
    await deny(f.setDoc(book(store),version(1)));
    await f.setDoc(book(store),version(2));
    assert.equal((await f.getDocFromServer(book(store))).data().revision,2);
    await deny(f.deleteDoc(book(store)));
    for(const subject of ['전자세금계산서','거래 명세표']){
        assert.equal(await processMail(raw(subject),save),1);
        assert.equal(await processMail(raw(subject),save),0);
    }
    assert.equal(await processMail(raw('일반 안내'),save),0);
    const root='officeFiles/'+c+'/inbox',snap=await f.getDocsFromServer(f.collection(store,root));
    assert.equal(snap.size,2);
    const item=snap.docs[0],key=root+'/'+item.id;
    assert.equal(item.data().total,110);
    assert.equal(Buffer.from(await s.getBytes(s.ref(bucket,key))).readUInt16BE(0),0xffd8);
    await deny(f.updateDoc(item.ref,{total:'110'}));
    await deny(f.updateDoc(item.ref,{total:120}));
    await deny(s.uploadBytes(s.ref(bucket,root+'/'+'a'.repeat(64)),Buffer.from('raw'),{contentType:'application/octet-stream'}));
    await f.updateDoc(item.ref,{supply:200,tax:20,total:220,status:'pending'});
    await f.updateDoc(item.ref,{status:'checked'});
    const posting={linkedId:'mail_'+item.id,linkedKind:'costs'};
    await deny(f.updateDoc(item.ref,posting));
    const target=f.doc(store,'companies',c,'costs',posting.linkedId);
    const ctx={OfficeFiles:{valid:()=>true},Sync:{companyId:c},App:{currentUser:{uid:'admin'}},
        FB:{doc:(...a)=>f.doc(store,...a),transaction:fn=>f.runTransaction(store,fn)},
        Store:{nextBillingRound:()=>1}};
    const load=(file,name)=>Function(...Object.keys(ctx),require('fs').readFileSync(__dirname+'/../js/'+file+'.js','utf8')+';return '+name)(...Object.values(ctx));
    const mail=load('mail-ledger','MailLedger'),box={company:c,path:root};
    const x={id:item.id,...(await f.getDoc(item.ref)).data()};
    const d={kind:'costs',mode:'tax',siteName:'현장',siteId:'site',category:'자재비',vendor:'업체',date:'2026-12-10',due:'2026-12-31',name:'테스트'};
    await mail.commit(box,x,d,'');
    await assert.rejects(mail.commit(box,x,d,''));
    const cost=(await f.getDoc(target)).data();
    assert.equal(cost.siteId,'site');assert.equal(cost.paymentStatus,'미지급');assert.equal(cost.amount,220);
    const other=snap.docs[1];await f.updateDoc(other.ref,{status:'checked'});
    await mail.commit(box,{id:other.id,...other.data()},{...d,kind:'billings',contractId:'ct'},'');
    const sale=(await f.getDoc(f.doc(store,'companies',c,'billings','mail_'+other.id))).data();
    assert.equal(sale.billAmount,110);assert.equal(sale.paidAmount,0);
    ctx.Store.getBillings=()=>[sale];ctx.Store.getCosts=()=>[cost];
    const group=mail.summary((await f.getDocs(f.collection(store,root))).docs.map(r=>r.data())).groups[0];
    assert.equal(group.open,220);assert.equal(group.sell,110);assert.equal(group.input,20);assert.equal(group.output,10);
    const liveStore=Function(require('fs').readFileSync(__dirname+'/../js/store.js','utf8')+';return Store')();
    ctx.Store.billingBalance=liveStore.billingBalance;
    ctx.TradeBook=load('trade-book','TradeBook');
    const desk=load('accounting-desk','AccountingDesk');
    const [row]=desk.posted('2026-12',[sale],[cost,{...cost,approvalStatus:'대기'}]);
    assert.deepEqual([row.open,row.due,row.cost,row.input,row.output],[110,220,200,20,10]);
    const [paid]=desk.posted('2026-12',[{...sale,paidAmount:60}],[{...cost,paymentStatus:'지급완료'}]);
    assert.deepEqual([paid.open,paid.due,paid.cost],[50,0,200]);
    console.log('확정 → 대표 화면 미수·미지급·원가·매입매출세액·부분입금 통과');
    const tax=load('trade-book','TradeBook').build(2026,[sale],[cost],null,false);
    assert.equal(tax.rows[11].input,20);assert.equal(tax.rows[11].output,10);
    console.log('메일 → 현장 매입·미지급 / 매출 기성 / 거래처별 집계 / 부가세 / 중복 차단 통과');
    await deny(f.updateDoc(item.ref,{status:'pending'}));
    await deny(f.updateDoc(item.ref,{linkedId:'other'}));
    for(const u of [all.worker,all.other]){
        await deny(f.getDocFromServer(f.doc(u.store,key)));await deny(s.getBytes(s.ref(u.bucket,key)));
    }
    const direct=f.doc(store,root,'b'.repeat(64));
    const manual={...item.data(),at:f.serverTimestamp(),sender:'',vendor:'테스트 업체'};
    await deny(f.setDoc(direct,{...manual,vendor:'x'.repeat(81)}));
    await deny(f.setDoc(direct,{...manual,sender:'demo@example.org'}));
    await deny(f.setDoc(direct,{...manual,category:'매출 · 세금계산서',forecastDue:'paid',forecastSite:'본사'}));
    await deny(f.setDoc(direct,{...manual,category:'매입 · 거래명세서',forecastDue:'invalid',forecastSite:'본사'}));
    await deny(f.setDoc(direct,{...manual,account:'invalid'}));
    await f.setDoc(f.doc(store,root,'e'.repeat(64)),{...manual,category:'매출 · 세금계산서',forecastSite:'현장',forecastDue:'',account:'제작매출'});

    await f.setDoc(direct,{...manual,category:'매입 · 거래명세서',forecastDue:'2026-12-31',forecastSite:'본사'});
    await deny(f.getDocFromServer(f.doc(all.worker.store,root,'b'.repeat(64))));
    const form='officeFiles/'+c+'/templates/'+item.id;
    await f.setDoc(f.doc(store,form),{name:'demo',date:'',status:'pending',category:'demo',size:6,sender:'',at:f.serverTimestamp()});
    await s.uploadBytes(s.ref(bucket,form),Buffer.from('sample'),{contentType:'application/octet-stream'});
    assert((await f.getDocFromServer(f.doc(all.worker.store,form))).exists());
    assert.equal(Buffer.from(await s.getBytes(s.ref(all.worker.bucket,form))).toString(),'sample');
    await deny(f.deleteDoc(f.doc(all.worker.store,form)));
    await deny(s.getBytes(s.ref(all.other.bucket,form)));
    await s.deleteObject(s.ref(bucket,form));await f.deleteDoc(f.doc(store,form));
    console.log('자동 분류·중복·일반메일 제외·검토·양식 다운로드·권한 검사 통과');
})().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>Promise.all(Object.values(all).map(x=>f.terminate(x.store))));
