// 사무실 PC에서만 실행. 비밀값은 시작 시 표준 입력으로 받고 파일이나 로그에 남기지 않는다.
const fs=require('node:fs'),crypto=require('node:crypto'),path=require('node:path');
const {ImapFlow}=require('imapflow'),{simpleParser}=require('mailparser');
const {initializeApp}=require('firebase/app'),auth=require('firebase/auth');
const db=require('firebase/firestore'),st=require('firebase/storage');
const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
function classify(v){
    const t=String(v||'').replace(/\s/g,'');
    return /세금계산서/.test(t)?'세금계산서':/거래명세(?:서|표)?|거래내역서/.test(t)?'거래명세서':/매입|매출/.test(t)?'자료':'';
}
function permitted(name,b){
    if(!b.length||b.length>20971520||/[\u0000-\u001f\u202a-\u202e]/.test(name)||name.length>160)return false;
    const start=b.subarray(0,1024).toString('utf8').trim();
    if(/\.pdf$/i.test(name))return start.startsWith('%PDF-');
    if(/\.xml$/i.test(name))return /^<(\?xml|[\w:-]*TaxInvoice)/i.test(start)&&!/<!(DOCTYPE|ENTITY)/i.test(b.toString('utf8'));
    if(/\.xlsx$/i.test(name))return b.length>=2&&b.readUInt16BE(0)===0x504b&&b.includes(Buffer.from('xl/workbook.xml'));
    if(/\.xls$/i.test(name))return b.subarray(0,8).toString('hex')==='d0cf11e0a1b11ae1';
    if(/\.jpe?g$/i.test(name))return b[0]===255&&b[1]===216;
    return /\.png$/i.test(name)&&b.subarray(0,8).toString('hex')==='89504e470d0a1a0a';
}
async function processMail(source,save){
    const msg=await simpleParser(source,{skipHtmlToText:true,skipTextToHtml:true,skipImageLinks:true});
    const topic=classify(msg.subject),sender=(msg.from?.value?.[0]?.address||'').slice(0,200);
    const date=(msg.date||new Date()).toLocaleDateString('sv-SE',{timeZone:'Asia/Seoul'});
    let count=0;
    for(const a of msg.attachments){
        const name=a.filename||'',kind=classify(name),type=kind==='자료'?(topic||kind):(kind||topic);
        const text=(name+' '+(msg.subject||'')).replace(/\s/g,'');
        const buy=text.includes('매입'),sell=text.includes('매출');
        const category=type&&(buy===sell?type:(buy?'매입 · ':'매출 · ')+type);
        if(!category||a.contentDisposition==='inline'||!permitted(name,a.content))continue;
        if(!classify(name)&&/\.(png|jpg|jpeg)$/i.test(name))continue;
        const id=hash(a.content);
        if(await save(id,a.content,{name,category,sender,date,size:a.content.length,status:'pending'}))count++;
    }
    return count;
}
function uploader(store,bucket,c){
    const root='officeFiles/'+c+'/inbox';
    return async(id,bytes,meta)=>{
        const record=db.doc(store,root,id),file=st.ref(bucket,root+'/'+id);
        if((await db.getDocFromServer(record)).exists())return false;
        let result;
        try{result=await require('./evidence.cjs').convert(meta.name,bytes);}
        catch{console.warn('이미지 변환 실패 1건 · 네이버 원본을 확인하세요. 재시작 시 최근 3개월 재확인');return false;}
        const {bytes:image,...values}=result;
        const imageHash=hash(image);
        meta={...meta,...values,imageHash,size:image.length,name:meta.name.replace(/\.[^.]+$/,'').slice(0,155)+'.jpg'};
        try{await st.uploadBytes(file,image,{contentType:'image/jpeg',cacheControl:'private,no-store'});}
        catch(e){if(hash(Buffer.from(await st.getBytes(file,20971520)))!==imageHash)throw e;}
        return db.runTransaction(store,async tx=>{
            if((await tx.get(record)).exists())return false;
            tx.set(record,{...meta,at:db.serverTimestamp()});return true;
        });
    };
}
function names(node){return node?[node.dispositionParameters?.filename,node.parameters?.name,...(node.childNodes||[]).flatMap(names)].filter(Boolean):[];}
function sinceKorea(now=new Date()){
    const k=new Date(now.getTime()+9*3600000);
    const y=k.getUTCFullYear(),m=k.getUTCMonth()-3;
    return new Date(Date.UTC(y,m,Math.min(k.getUTCDate(),new Date(Date.UTC(y,m+1,0)).getUTCDate())));
}
async function poll(cfg,save,state,Client=ImapFlow){
    const client=new Client({host:'imap.naver.com',port:993,secure:true,auth:{user:cfg.mail,pass:cfg.appPassword},logger:false,disableAutoIdle:true});
    client.on('error',()=>{});
    let added=0,skip=0,candidates=0,scanned=0,matched=0,links=0;
    const since=sinceKorea();
    function report(){
        const result={since:since.toISOString().slice(0,10),checkedAt:new Date().toISOString(),scanned,candidates,matched,links,added,skip};
        console.log('조회 완료 · 메일',scanned,'대상',candidates,'첨부',matched,'링크·미지원',links,'신규',added,'대용량 제외',skip);
        if(cfg.report)fs.writeFileSync(cfg.report,JSON.stringify(result));
    }
    try{
        await client.connect();
        const box=await client.mailboxOpen(cfg.folder,{readOnly:true});
        if(!box.readOnly)throw Error('readonly');
        const version=String(box.uidValidity);
        const start=state.version===version?state.uid+1:1;
        const end=Number(box.uidNext)-1;
        if(end<start)return report();
        const ids=await client.search({uid:start+':'+end,since},{uid:true});
        if(!Array.isArray(ids))throw Error('search');
        ids.sort((a,b)=>a-b);
        const query={envelope:true,bodyStructure:true,size:true};
        for(let i=0;i<ids.length;i+=50){
          const batch=ids.slice(i,i+50);
          const headers=new Map((await client.fetchAll(batch.join(','),query,{uid:true})).map(h=>[h.uid,h]));
          for(const uid of batch){
            const h=headers.get(uid);
            if(!h)continue;
            scanned++;
            const topic=classify(h.envelope?.subject)||names(h.bodyStructure).some(classify);
            if(topic)candidates++;
            if(topic&&h.size<=30*1024*1024){
                const mail=await client.fetchOne(String(uid),{source:true},{uid:true});
                if(!mail?.source)throw Error('source');
                const before=matched;
                added+=await processMail(mail.source,(...args)=>{matched++;return save(...args)});
                if(matched===before)links++;
            }else if(topic)skip++;
            state.version=version;state.uid=uid;
          }
          console.log("조회 진행",Math.min(i+50,ids.length),"/",ids.length,"신규",added);
        }
        state.version=version;state.uid=end;
    }finally{await client.logout().catch(()=>{});}
    report();
}
async function start(cfg){
    if(!cfg.backup&&(!cfg.folder||!cfg.appPassword||!cfg.password||!/^[-._a-z0-9]+@naver\.com$/i.test(cfg.mail)))throw Error('config');
    const src=fs.readFileSync(path.join(__dirname,'../js/firebase-config.js'),'utf8');
    const config=Object.fromEntries(Array.from(src.matchAll(/(projectId|apiKey|storageBucket|authDomain|appId):\s*"([^"]+)"/g),m=>[m[1],m[2]]));
    const app=initializeApp(config),store=db.getFirestore(app),bucket=st.getStorage(app);
    const {user}=await auth.signInWithEmailAndPassword(auth.getAuth(app),cfg.email,cfg.password);
    delete cfg.password;
    const c=(await db.getDocFromServer(db.doc(store,'users',user.uid))).data()?.companyId;
    if(!c||c!==cfg.company)throw Error('company');
    const state={},seen=new Map(),save=uploader(store,bucket,c);
    for(;;){
        const role=(await db.getDocFromServer(db.doc(store,'companies',c,'members',user.uid))).data()?.role;
        if(!['owner','admin'].includes(role))throw Error('role');
        try{
            if(cfg.backup){
                const result=await require('./backup.cjs').scan(cfg.backup,seen,processMail,save);
                console.log('메일',result.read,'신규 증빙',result.added,'제외',result.skipped,'파일 오류',result.failed);
            }else{
                if(cfg.testFile){
                    try{await require('./self-test.cjs').sendOnce(cfg)}
                    catch{console.error('테스트 발송 상태 확인 필요 · 자동 재발송 없이 수집만 계속합니다.')}
                    delete cfg.testFile;
                }
                await poll(cfg,save,state);
            }
        }
        catch(e){
            if(e.authenticationFailed||e.code==='permission-denied')throw e;
            console.error('수집 오류 · 10분 후 다시 시도합니다.');
        }
        await new Promise(resolve=>setTimeout(resolve,600000));
    }
}
module.exports={sinceKorea,poll,processMail,uploader,classify,names,permitted};
if(require.main===module){
    (async()=>{let raw='';process.stdin.setEncoding('utf8');for await(const part of process.stdin)raw+=part;
        const cfg=JSON.parse(raw.trim());raw='';await start(cfg);
    })().catch(()=>{console.error('연결 중단 · 회사 ID, 관리자 로그인, 백업 경로 또는 네이버 IMAP과 앱 비밀번호를 확인하세요.');process.exit(1);});
}
