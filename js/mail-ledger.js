var MailLedger={
    vendor(r,sale){return sale?(r.primeContractor||Store.getContracts().find(c=>c.id===r.contractId)?.client||''):r.vendor||''},
    rows(sale){return sale?Store.getBillings():Store.getCosts()},
    summary(rows,bySite=false){
        const groups=new Map(),missing=[];
        for(const x of rows){
            if(!x.linkedId)continue;
            const sale=x.linkedKind==='billings',r=this.rows(sale).find(v=>v.id===x.linkedId);
            if(!r){missing.push(x);continue}
            const vendor=bySite?(r.siteName||'본사'):(this.vendor(r,sale)||'거래처 미확인');
            const g=groups.get(vendor)||{vendor,buy:0,sell:0,open:0,input:0,output:0,unknown:0};
            groups.set(vendor,g);
            if(!sale&&r.approvalStatus!=='승인'){g.unknown++;continue}
            const amount=Number(sale?r.billAmount:r.amount);
            g[sale?'sell':'buy']+=amount;
            if(!sale&&r.paymentStatus!=='지급완료')g.open+=amount;
            if(r.vatMode==='tax'&&Number.isSafeInteger(r.vatAmount))g[sale?'output':'input']+=r.vatAmount;
            else if(!['zero','blocked'].includes(r.vatMode))g.unknown++;
        }
        return {groups:[...groups.values()],missing:missing.length};
    },
    draw(list,rows){
        const {groups,missing}=this.summary(rows);
        if(!groups.length&&!missing)return;
        const box=document.createElement('section'),h=document.createElement('h3');
        h.textContent='거래처별 장부 반영액 · 현재 메일 목록 기준';box.append(h);
        const table=document.createElement('table');table.style.cssText='width:100%;white-space:nowrap;text-align:right';
        const add=(cells)=>{const tr=table.insertRow();for(const v of cells){const td=tr.insertCell();td.style.padding='7px';td.textContent=typeof v==='number'?v.toLocaleString('ko-KR'):v}tr.cells[0].style.textAlign='left'};
        add(['거래처','매입(원)','매출','미지급','매입세액','매출세액','확인 필요(건)']);
        for(const g of groups)add([g.vendor,g.buy,g.sell,g.open,g.input,g.output,g.unknown]);
        add(['현장·본사','매입 원가(총액)','매출','미지급','매입세액','매출세액','확인 필요(건)']);
        for(const g of this.summary(rows,true).groups)add([g.vendor,g.buy,g.sell,g.open,g.input,g.output,g.unknown]);
        box.style.overflowX='auto';box.append(table);
        const note=document.createElement('small');note.textContent='승인 매입·청구 매출 기준. 미지급에는 홀딩 포함. 세액은 검토한 장부 기준입니다.'+(missing?' 연결 거래 조회 필요 '+missing+'건':'');box.append(note);list.append(box);
    },
    async commit(box,x,d,existing){
        const sale=d.kind==='billings',kind=d.kind,id=existing||'mail_'+x.id;
        if(!OfficeFiles.valid(box)||Sync.companyId!==box.company||!['costs','billings'].includes(kind))throw Error('회사 연결을 확인하세요.');
        const ref=FB.doc(box.path,x.id),target=FB.doc('companies/'+box.company+'/'+kind,id);
        const stale=()=>{throw Error('이미 반영됐거나 금액·검토 상태가 변경되었습니다. 새로고침하세요.')};
        await FB.transaction(async tx=>{
            const a=await tx.get(ref),b=await tx.get(target),m=a.data();
            if(!OfficeFiles.valid(box)||!m||m.linkedId||m.status!=='checked'||m.total!==x.total||m.tax!==x.tax||m.supply!==x.supply||!Number.isSafeInteger(m.total)||m.total<=0)stale();
            if(existing){
                const r=b.data();
                if(!r||r.mailLinked||Number(sale?r.billAmount:r.amount)!==m.total||(sale?r.billDate:r.date)!==d.date||this.vendor(r,sale)!==d.vendor)stale();
                const patch={mailLinked:true};
                if(d.mode&&d.mode!=='review'){
                    if(r.vatMode&&r.vatMode!=='review'&&!(r.vatMode==='tax'&&r.vatAmount==null))stale();
                    Object.assign(patch,{vatMode:d.mode,vatAmount:d.mode==='tax'?m.tax:null});
                }
                tx.update(target,patch);
            }else{
                if(b.exists())stale();
                const now=new Date().toISOString(),r={id,mailLinked:true,siteId:d.siteId,siteName:d.siteName,
                    createdAt:now,updatedAt:now,updatedBy:App.currentUser.uid||'admin',memo:'메일 증빙 검토 반영',
                    taxDate:d.date,vatMode:d.mode,vatAmount:d.mode==='tax'?m.tax:null};
                if(sale&&m.account)r.account=m.account;
                if(sale)Object.assign(r,{contractId:d.contractId,primeContractor:d.vendor,round:Store.nextBillingRound(d.contractId),progressRate:0,
                    billDate:d.date,expectedDate:d.due,billAmount:m.total,paidAmount:0,status:'청구완료'});
                else Object.assign(r,{vendor:d.vendor,date:d.date,dueDate:d.due,category:d.category,expenseClass:'일반 지출',
                    name:d.name,amount:m.total,paymentStatus:'미지급',approvalStatus:'승인'});
                tx.set(target,r);
            }
            tx.update(ref,{linkedId:id,linkedKind:kind});
        });
    },
    open(box,x){
        const dialog=document.createElement('dialog');
        dialog.id='mailPosting';
        dialog.className='bo-sheet';dialog.style.cssText='width:min(540px,94vw);max-height:90vh;margin:auto;overflow:auto;background:white;color:#172b43';
        dialog.innerHTML='<h2>증빙 장부 반영 · '+x.total.toLocaleString('ko-KR')+'원</h2><p>금액이 같은 기존 거래가 있으면 먼저 연결하세요. 연결 시 기존 장부 금액과 세액을 유지합니다.</p><form><div class="fields"></div><p role="alert" style="color:#b42318"></p><button class="btn btn-primary">장부 반영</button> <button type="button" class="btn btn-secondary">취소</button></form>';
        document.body.append(dialog);
        const form=dialog.querySelector('form'),area=form.querySelector('.fields'),msg=form.querySelector('p');
        dialog.addEventListener('close',()=>dialog.remove());form.querySelector('[type=button]').onclick=()=>dialog.close();
        function field(label,options,value=''){
            const l=document.createElement('label'),el=document.createElement(Array.isArray(options)?'select':'input');
            l.style.cssText='display:block;margin:10px 0';l.textContent=label;el.className='form-control';
            if(Array.isArray(options))for(const [v,t] of options)el.add(new Option(t,v));else el.type=options;
            el.value=value;l.append(el);area.append(l);return el;
        }
        const kind=field('거래 방향',[['','선택'],['costs','매입 · 승인 후 미지급'],['billings','매출 · 기성 청구']]);
        kind.onchange=()=>{
            while(area.children.length>1)area.lastChild.remove();
            msg.textContent='';form.onsubmit=e=>e.preventDefault();
            if(!kind.value)return;
            const sale=kind.value==='billings',matches=this.rows(sale).filter(r=>Number(sale?r.billAmount:r.amount)===x.total);
            const prior=field('동일 금액 거래',[['','신규 등록'],...matches.filter(r=>!r.mailLinked).map(r=>[r.id,[sale?r.billDate:r.date,this.vendor(r,sale),r.siteName||'본사',r.name||r.round+'회'].join(' · ')])]);
            const vendor=field('거래처','text',x.vendor||''),date=field('증빙일 · 메일 날짜를 확인하세요','date',x.date),due=field(sale?'입금 예정일':'지급 예정일','date');
            const sites=Store.getSites(),cts=Store.getContracts();
            const site=field(sale?'계약 · 현장':'비용 귀속',[['','선택'],...(sale?cts.map(c=>[c.id,[c.title,c.siteName,c.client].filter(Boolean).join(' · ')]):[['hq','본사'],...sites.map(s=>[s.id,s.name])])]);
            if(!sale){
                const hint=typeof PurchaseFlow==='undefined'?{}:PurchaseFlow.suggest({date:x.date,vendor:x.vendor},Store.getCosts());
                const siteName=typeof AccountingDesk==='undefined'?x.forecastSite||hint.site:AccountingDesk.site(x,false);
                site.value=siteName==='본사'?'hq':sites.find(s=>s.name===siteName)?.id||'';
                if(TradeBook.dateOK(x.forecastDue))due.value=x.forecastDue;
                else if(x.forecastDue!=='paid'&&hint.due)due.value=hint.due;
            }
            if(sale&&typeof AccountingDesk!=='undefined'){
                const name=AccountingDesk.site(x,true),options=cts.filter(c=>c.siteName===name&&name&&PurchaseFlow.norm(c.client)===PurchaseFlow.norm(x.vendor));
                if(options.length===1)site.value=options[0].id;
            }
            site.onchange=()=>{if(sale&&!vendor.value)vendor.value=cts.find(c=>c.id===site.value)?.client||''};
            const category=sale?null:field('원가 항목',Store.COST_CATEGORIES.map(k=>[k,k]),typeof AccountingDesk==='undefined'?'기타':AccountingDesk.account(x,false));
            const title=sale?null:field('비용명','text',x.category);
            const mode=field('부가세 처리',[['','선택'],['tax',sale?'과세 매출':'공제 확인한 매입'],['zero','세액 없음'],['review','세액 미확인 · 추후 확인'],...(!sale?[['blocked','불공제']]:[])]);
            if(x.tax==null)mode.value='review';
            prior.onchange=()=>{
                const old=matches.find(r=>r.id===prior.value);
                const locked=old&&old.vatMode&&old.vatMode!=='review'&&!(old.vatMode==='tax'&&old.vatAmount==null);
                for(const l of [...area.children].slice(2))l.style.display=old?'none':'block';
                mode.parentElement.style.display=locked?'none':'block';
                mode.value=locked||x.tax==null?'review':'';
            };
            form.onsubmit=async e=>{
                e.preventDefault();const old=matches.find(r=>r.id===prior.value),ct=sale&&cts.find(c=>c.id===site.value);
                const loc=sites.find(s=>s.id===(sale?ct?.siteId:site.value));
                const d={kind:kind.value,vendor:old?this.vendor(old,sale):vendor.value.trim(),date:old?(sale?old.billDate:old.date):date.value,
                    due:due.value,mode:mode.value,siteId:loc?.id||'',siteName:loc?.name||ct?.siteName||'',contractId:ct?.id||'',category:category?.value,name:title?.value.trim()};
                if(!d.vendor||d.vendor.length>80||/[<>]/.test(d.vendor+(d.name||''))||!TradeBook.dateOK(d.date))return msg.textContent='거래처와 거래일을 확인하세요.';
                if(!d.mode)return msg.textContent='부가세 처리를 선택하세요.';
                if((d.mode==='tax'&&!(Number.isSafeInteger(x.tax)&&x.tax>0&&x.tax<=x.total))||(d.mode==='zero'&&x.tax))return msg.textContent='이미지 확인에서 세액을 먼저 확인하세요.';
                if(!old){
                    if(!sale&&x.forecastDue==='paid')return msg.textContent='이미 지급한 거래입니다. 기존 비용과 연결하세요.';
                    if(!site.value||!d.mode||(!sale&&!d.name))return msg.textContent='현장 또는 본사, 비용명, 부가세 처리를 확인하세요.';
                    if(matches.some(r=>(sale?r.billDate:r.date)===d.date&&this.vendor(r,sale).replace(/\s/g,'')===d.vendor.replace(/\s/g,'')))return msg.textContent='같은 날짜·거래처·금액 거래가 있습니다. 기존 거래를 확인하세요.';
                    if(sale&&ct.amount&&Store.getBillings().filter(r=>r.contractId===ct.id).reduce((s,r)=>s+Number(r.billAmount),x.total)>Number(ct.amount))return msg.textContent='계약액 초과입니다. 기성청구에서 계약을 확인하세요.';
                }
                if(!confirm(d.vendor+' · '+d.date+' · '+x.total.toLocaleString('ko-KR')+'원 '+(old?'기존 거래에 연결':sale?'매출 청구 등록':'매입 승인 및 미지급 등록')+'하시겠습니까?'))return;
                const btn=form.querySelector('button');btn.disabled=true;
                try{await this.commit(box,x,d,prior.value);dialog.close();if(typeof OwnerCash!=='undefined')OwnerCash.month=d.date.slice(0,7);App.showToast('확정한 거래가 대표 화면에 연결됩니다.','success')}
                catch(err){msg.textContent=err.message;btn.disabled=false}
            };
        };
        kind.required=true;if(x.vendor&&/^(매입|매출)/.test(x.category)){kind.value=x.category.startsWith('매출')?'billings':'costs';kind.onchange()}dialog.showModal();
    }
};
