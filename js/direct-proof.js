// 직접 내려받은 증빙은 브라우저 안에서만 읽고 검토한 이미지와 금액만 저장한다.
var DirectProof={
    norm:v=>String(v??'').normalize('NFKC').replace(/\s/g,''),
    money(v){
        const t=this.norm(v).replace(/^[₩￦]/,'').replace(/원$/,'');
        return /^-?(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(t)&&Math.abs(+t.replaceAll(',',''))<1e15?+t.replaceAll(',',''):null;
    },
    date(v){
        const m=this.norm(v).match(/(20\d\d)[년./-]?(\d{1,2})[월./-]?(\d{1,2})(?!\d)/);
        const d=m&&[m[1],m[2].padStart(2,'0'),m[3].padStart(2,'0')].join('-');
        return d&&TradeBook.dateOK(d)?d:'';
    },
    party(s,b,kind){
        const ours=v=>/플랜트팩토리/.test(this.norm(v));
        let type=ours(s)&&!ours(b)?'청구':ours(b)&&!ours(s)?'지출':kind;
        return {type:type||'검토',vendor:(type==='청구'?b:type==='지출'?s:!b?s:!s?b:'')||''};
    },
    parse(text,file,base){
        const lines=text.normalize('NFKC').split(/\r?\n/).map(l=>l.trim()).filter(Boolean);
        const t=this.norm(text);
        const taxBill=/세금계산서|전자계산서/.test(t+this.norm(file));
        const kind=taxBill?'세금계산서':/거래명세|거래내역서/.test(t+this.norm(file))?'거래명세서':base.kind;
        const label=(pattern)=>{
            const vals=[];
            for(const l of lines){
                const m=this.norm(l).match(new RegExp('^(?:'+pattern+')(?:합계|금액)?[:：]?([₩￦]?-?[0-9,]+)(?:원)?$'));
                if(m)vals.push(this.money(m[1]));
                for(const a of l.matchAll(new RegExp('(?:^|\\s)(?:'+pattern+')\\s*[:：]?\\s*([₩￦]?-?[0-9,]+)(?=원|\\s|$)','g')))vals.push(this.money(a[1]));
            }
            return vals.length&&new Set(vals).size===1?vals[0]:null;
        };
        let supply=label('공급가액|공급금액'),tax=label('세액|부가세|부가가치세'),total=label('합계금액|총합계|총액|청구금액|합계');
        let tableDate='';
        for(let i=0;i<lines.length-1;i++){
            const header=this.norm(lines[i]);
            if(!/공급가액.*세액/.test(header)||/\d/.test(header))continue;
            let values=lines[i+1];
            if(/^작성일/.test(header)){
                const stamp=values.match(/^20\d{2}\s*[.년/-]?\s*\d{1,2}\s*[.월/-]?\s*\d{1,2}(?:일)?(?=\s|$)/);
                if(stamp){tableDate=this.date(stamp[0]);values=values.slice(stamp[0].length)}
            }
            const nums=values.match(/-?\d{1,3}(?:,\d{3})+|-?\d+/g)||[];
            if(nums.length===2&&!/합계금액/.test(header)){supply??=this.money(nums[0]);tax??=this.money(nums[1]);}
            if(nums.length===3&&/합계금액/.test(header)){
                const a=nums.map(x=>this.money(x));
                if(header.indexOf('합계금액')<header.indexOf('공급가액'))a.push(a.shift());
                if(a[0]+a[1]===a[2]){supply??=a[0];tax??=a[1];total??=a[2]}
            }
        }
        const find=p=>lines.map(l=>l.match(p)?.[1]?.trim()).find(Boolean)||'';
        let supplier=find(/^(?:공급자|매입처)\s*[:：]?\s*(.{2,80})$/),buyer=find(/^(?:공급받는자|수신처|매출처)\s*[:：]?\s*(.{2,80})$/);
        const names=lines.flatMap(l=>[...l.matchAll(/상\s*호(?:\s*\(법인명\))?\s*[:：]?\s*(.+?)(?=\s*(?:성\s*명|대표자|상\s*호|$))/g)].map(m=>m[1].trim()));
        if(names.length===2&&taxBill)[supplier,buyer]=names;
        const parties=this.party(supplier,buyer,base.type);
        const date=this.date(find(/^(?:작\s*성\s*일\s*자?|거래일자?)\s*[:：]?\s*(20.+)$/))||tableDate||base.date||this.date(text);
        if(/단위[:：]?(천|만|백만)원/.test(t))supply=tax=total=null;
        const sum=supply!=null&&tax!=null?supply+tax:null;
        if(total==null&&sum==null&&!/단위[:：]?(천|만|백만)원/.test(t)){
            const found=[];
            for(let i=0;i<lines.length;i++){
                const line=this.norm(lines[i]);
                const m=line.match(/^(?:최종합계|총합계|합계금액|청구합계|결제금액|지급합계|총청구금액|총합계금액|거래금액|합계액)(?:\(부가세포함\)|\(원\))?[:：₩￦금]*(.*)$/);
                if(m){
                    const v=this.money((m[1]||lines[i+1]||'').replace(/원정$/,'원'));
                    if(v!=null)found.push(v);
                }
            }
            if(new Set(found).size===1)total=found[0];
        }
        return {kind,supply,tax,amount:total??sum??(taxBill?null:base.amount||null),date,
            type:parties.type,vendor:parties.vendor||base.vendor||find(/^(?:공급업체|판매처|업체명|거래처명|상호)\s*[:：]\s*(.+)$/)||find(/^거래처\s*[:：]\s*(.+)$/)};
    },
    xml(raw){
        if(/<!DOCTYPE|<!ENTITY/i.test(raw))throw Error('XML');
        const doc=new DOMParser().parseFromString(raw,'application/xml');
        if(doc.documentElement.localName!=='TaxInvoice')throw Error('XML');
        const node=(root,name)=>root?.getElementsByTagNameNS('*',name)[0];
        const val=(root,k)=>node(root,k)?.textContent.trim()||'';
        const docInfo=node(doc,'TaxInvoiceDocument'),sum=node(doc,'SpecifiedMonetarySummation');
        if(!sum)throw Error('XML');
        const party=k=>val(node(doc,k),'Name');
        const s=party('InvoicerParty'),b=party('InvoiceeParty');
        const supply=this.money(val(sum,'ChargeTotalAmount')),tax=this.money(val(sum,'TaxTotalAmount'));
        const amount=this.money(val(sum,'GrandTotalAmount'))??(supply!=null&&tax!=null?supply+tax:null);
        const date=this.date(val(docInfo,'IssueDateTime').split('T')[0].replace(/[-.]/g,'').slice(0,8));
        return {...this.party(s,b),kind:'세금계산서',date,supply,tax,amount,method:'XML 요약',
            preview:['전자세금계산서 · XML 요약','작성일 '+date,'공급자 '+s,'공급받는자 '+b,'공급가액 '+(supply??''),'세액 '+(tax??''),'합계 '+(amount??'')].join('\n')};
    },
    list(rows,file){
        const i=rows.findIndex(r=>r.some(v=>/^작성일자?$/.test(this.norm(v)))&&r.some(v=>/^공급가액/.test(this.norm(v)))&&r.some(v=>/^세액/.test(this.norm(v)))&&r.some(v=>/승인번호|상호|거래처/.test(this.norm(v))));
        if(i<0)return null;
        const cols=rows[i].map(this.norm);
        const result=[];
        for(let j=i+1;j<rows.length;j++){
            const r=rows[j],get=re=>r[cols.findIndex(k=>re.test(k))];
            const date=this.date(get(/^작성일/));
            if(!date)continue;
            const supply=this.money(get(/^공급가액/)),tax=this.money(get(/^세액/)),amount=this.money(get(/^(합계금액|합계액|총금액)/))??(supply!=null&&tax!=null?supply+tax:null);
            const partners=cols.map((k,n)=>/^상호/.test(k)?r[n]:null).filter(Boolean);
            const s=get(/^공급자상호/)||(partners.length===2?partners[0]:''),b=get(/^공급받는자상호/)||(partners.length===2?partners[1]:'');
            const a=this.party(s,b,/매입/.test(file)&&!/매출/.test(file)?'지출':/매출/.test(file)&&!/매입/.test(file)?'청구':'검토');
            const vendor=String(a.vendor||get(/^거래처/)||(partners.length===1?partners[0]:''));
            result.push({kind:'세금계산서',date,supply,tax,amount,type:a.type,vendor,method:'표',row:j+1,
                preview:cols.map((c,k)=>c&&r[k]!=null&&r[k]!==''?c+'   '+r[k]:'').filter(Boolean).join('\n')});
        }
        return result.length?result:null;
    }
};
Object.assign(DirectProof,{
    async photo(file){
        const bitmap=await createImageBitmap(file);
        try{
            const ratio=Math.min(1,2400/Math.max(bitmap.width,bitmap.height));
            const c=document.createElement('canvas');c.width=bitmap.width*ratio;c.height=bitmap.height*ratio;
            const g=c.getContext('2d');g.fillStyle='white';g.fillRect(0,0,c.width,c.height);
            g.drawImage(bitmap,0,0,c.width,c.height);return c;
        }finally{bitmap.close()}
    },
    async scanPhoto(file){
        const base=new URL('js/import-lib/',document.baseURI).href;
        if(!window.Tesseract)await TimeSheet.script('tesseract.min.js');
        const worker=await Tesseract.createWorker('kor',1,{workerPath:base+'worker.min.js',corePath:base+'tesseract-core-lstm.wasm.js',langPath:base.slice(0,-1),workerBlobURL:false});
        try{return (await worker.recognize(await this.photo(file))).data.text}
        finally{await worker.terminate()}
    },
    async image(r){
        const file=r.sourceFile;
        let c=document.createElement('canvas');
        if(/\.pdf$/i.test(file.name)){
            const lib=await import('./import-lib/pdf.min.mjs');
            const doc=await lib.getDocument({data:await file.arrayBuffer(),isEvalSupported:false}).promise;
            try{
                const page=await doc.getPage(parseInt(r.page)),size=page.getViewport({scale:1});
                const viewport=page.getViewport({scale:2300/Math.max(size.width,size.height)});
                c.width=viewport.width;c.height=viewport.height;
                await page.render({canvasContext:c.getContext('2d'),viewport}).promise;
            }finally{await doc.destroy()}
        }else if(/\.(png|jpe?g)$/i.test(file.name))c=await this.photo(file);
        else{
            const lines=r.preview.split('\n').flatMap(l=>l.match(/.{1,75}/gu)||[]);
            if(!lines.length||lines.length>460)throw Error('표가 너무 크거나 비어 있습니다. 파일을 나눠주세요.');
            c.width=1800;c.height=100+lines.length*38;
            const g=c.getContext('2d');g.fillStyle='white';g.fillRect(0,0,c.width,c.height);
            g.fillStyle='#1655ac';g.font='bold 25px sans-serif';g.fillText(file.name+' · '+r.page,30,46,1740);
            g.fillStyle='#172846';g.font='22px sans-serif';lines.forEach((v,i)=>g.fillText(v,30,98+38*i,1740));
        }
        return c;
    },
    valid(box){return box.isConnected&&box.owner===App.currentUser&&box.company===App.currentUser?.companyId&&App.isAdminUser()},
    problem(r){
        if(r.hold)return '원본 금액 확인';
        if(!TradeBook.dateOK(r.date))return '작성일 확인';
        if(!r.vendor.trim()||r.vendor.length>80||/[<>]/.test(r.vendor))return '거래처 확인';
        if(!['청구','지출'].includes(r.type))return '매입 또는 매출 선택';
        if(!Number.isSafeInteger(r.amount)||r.amount<=0)return '양수 합계 확인';
        if([r.supply,r.tax,r.amount].some(v=>v!=null&&(!Number.isSafeInteger(v)||v<0||v>r.amount||v>=1e15)))return '금액 확인';
        if(r.supply!=null&&r.tax!=null&&r.supply+r.tax!==r.amount)return '공급가액과 세액 합산 불일치';
        return '';
    },
    async fileKey(r){
        this.digests??=new WeakMap();
        if(!this.digests.has(r.sourceFile))this.digests.set(r.sourceFile,r.sourceFile.arrayBuffer().then(v=>OfficeFiles.digest(v)));
        const digest=await this.digests.get(r.sourceFile);
        return r.multi?OfficeFiles.digest(new TextEncoder().encode(digest+'|'+r.page)):digest;
    },
    async store(box,r,forecast){
        if(!this.valid(box)||this.problem(r))throw Error('입력 내용을 확인하세요.');
        const data={name:r.file.replace(/\.[^.]+$/,'').slice(0,132)+'_'+String(r.page).slice(0,16)+'.jpg',category:(r.type==='청구'?'매출':'매입')+' · '+r.kind,
            date:r.date,vendor:r.vendor,sender:'',method:r.method,supply:r.supply??null,tax:r.tax??null,total:r.amount,status:'pending'};
        if(forecast)Object.assign(data,forecast);
        const id=await this.fileKey(r);
        const root='officeFiles/'+box.company+'/inbox/',ref=FB.doc(root+id),obj=FB.storageRef(root+id);
        if((await FB.getDoc(ref)).exists())return false;
        const c=await this.image(r);
        const blob=await new Promise(resolve=>c.toBlob(resolve,'image/jpeg',0.9));
        if(!blob||blob.size>20971520)throw Error('이미지 크기 확인');
        let bytes=new Uint8Array(await blob.arrayBuffer());
        if(!this.valid(box))throw Error('화면 변경');
        try{await FB.uploadBytes(obj,bytes,{contentType:'image/jpeg',cacheControl:'private,no-store'})}
        catch(e){
            if((await FB.getDoc(ref)).exists())return false;
            const saved=await FB.getBytes(obj,20971520);
            if(await OfficeFiles.digest(saved)!==await OfficeFiles.digest(bytes))throw e;
        }
        data.imageHash=await OfficeFiles.digest(bytes);data.size=bytes.length;
        return FB.transaction(async tx=>{
            if((await tx.get(ref)).exists())return false;
            if(!this.valid(box))throw Error('화면 변경');
            tx.set(ref,{...data,at:FB.serverTimestamp()});return true;
        });
    },
    bulk(box,rows,totals){
        if(!rows.length)return;
        const b=document.createElement('button');b.className='btn btn-primary';b.disabled=!!box.saving;
        b.textContent='확인 가능한 '+rows.length+'건 증빙함 저장';
        b.onclick=async()=>{
            if(box.saving||rows.some(r=>r.busy||r.saved)||!confirm(rows.length+'건을 검토 대기로 저장할까요? 실제 장부에는 반영되지 않습니다.'))return;
            const status=box.querySelector('#tradeStatus');
            box.saving=true;box.inert=true;
            let saved=0,failed=0,dup=0;
            try{
                for(const r of rows){
                    if(!this.valid(box))break;
                    status.textContent='증빙 저장 중 '+(saved+failed+dup+1)+' / '+rows.length;
                    try{
                        if(await this.store(box,r)){saved++;r.saved='증빙함 저장 완료'}
                        else{dup++;r.saved='이미 등록된 파일'}
                    }catch{failed++}
                }
            }finally{
                box.inert=false;box.saving=false;
                status.textContent='저장 '+saved+'건 · 기존 등록 '+dup+'건 · 실패 '+failed+'건';
                TradeScan.draw(box);
            }
        };
        totals.append(b);
    },
    controls(box,r,line,fields,duplicate){
        const preview=document.createElement('button');preview.className='btn btn-secondary';preview.textContent='증빙 미리보기';
        const area=document.createElement('div');line.append(area);
        preview.onclick=async()=>{
            if(area.childElementCount){area.replaceChildren();return}
            preview.disabled=true;
            try{const c=await this.image(r);c.style.cssText='max-width:100%;height:auto';area.append(c)}
            catch(e){alert(e.message)}finally{preview.disabled=false}
        };
        const save=document.createElement('button');save.className='btn btn-primary';
        const issue=this.problem(r);
        save.textContent=r.saved||issue||(duplicate?'중복 확인':'증빙함 저장');
        save.disabled=!!(issue||duplicate||r.saved||r.busy);
        save.onclick=async()=>{
            if(r.busy||r.saved)return;
            r.busy=true;fields.querySelectorAll('input,select,button').forEach(el=>el.disabled=true);
            try{
                const ok=await this.store(box,r);r.saved=ok?'증빙함 저장 완료':'이미 등록된 파일';
            }catch(e){alert('저장 실패 · '+e.message)}
            finally{r.busy=false;if(this.valid(box))TradeScan.draw(box)}
        };
        fields.append(preview,save);
        if(r.saved){
            fields.querySelectorAll('input,select').forEach(el=>el.disabled=true);
            const a=document.createElement('a');a.href='#inbox';a.textContent='증빙함에서 검토';fields.append(a);
        }
    }
});
