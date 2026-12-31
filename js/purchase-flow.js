// 금액은 부가세 포함 원 단위. 승인 장부와 예상 증빙을 분리하고 실제 지급 기록은 변경하지 않는다.
var PurchaseFlow={
    month:'',records:[],ready:false,error:false,owner:null,company:null,
    reset(){
        this.unsubscribe?.();this.unsubscribe=null;
        this.owner=this.company=null;this.records=[];this.month='';this.ready=this.error=false;
    },
    connect(){
        const u=App.currentUser;
        if(!App.isAdminUser()||!u?.companyId){this.reset();return}
        if(this.owner===u&&this.company===u.companyId&&this.unsubscribe)return;
        this.reset();this.owner=u;this.company=u.companyId;
        const company=u.companyId;
        const update=(rows,err)=>{
            if(this.owner!==u||u!==App.currentUser||company!==this.company||!App.isAdminUser())return;
            this.records=rows;this.ready=!err;this.error=err;
            if(App.currentPage==='dashboard'&&!document.querySelector('#ownerBalance')?.closest('section')?.contains(document.activeElement))App.refreshPage();
            else if(App.currentPage==='costs')this.paint(TradeScan.panel);
        };
        if(typeof FB==='undefined'||typeof Sync==='undefined'||Sync.MODE!=='cloud'){this.error=true;return}
        this.unsubscribe=FB.onSnapshot(FB.collection('officeFiles/'+company+'/inbox'),{includeMetadataChanges:true},snap=>{
            if(snap.metadata.fromCache)return;
            update(snap.docs.map(d=>({...d.data(),id:d.id})),false);
        },()=>update([],true));
    },
    norm:s=>String(s||'').normalize('NFKC').replace(/주식회사|\(주\)|\s/g,'').toLowerCase(),
    shift(m,offset,day=31){
        const y=Number(m.slice(0,4)),n=Number(m.slice(5))-1+offset;
        return new Date(Date.UTC(y,n,Math.min(day,new Date(Date.UTC(y,n+1,0)).getUTCDate()))).toISOString().slice(0,10);
    },
    suggest(r,costs){
        if(!TradeBook.dateOK(r.date))return {due:'',site:'',reason:'작성일 확인'};
        const history=costs.filter(x=>this.norm(r.vendor)&&this.norm(x.vendor)===this.norm(r.vendor)&&x.approvalStatus==='승인'&&TradeBook.dateOK(x.date)&&x.date<=r.date).sort((a,b)=>b.date.localeCompare(a.date)).slice(0,3);
        const sites=new Set(history.map(c=>c.siteName||'본사'));
        const terms=history.filter(c=>TradeBook.dateOK(c.dueDate)&&c.dueDate>=c.date).map(c=>{
            const date=new Date(c.date),due=new Date(c.dueDate);
            const offset=(due.getUTCFullYear()-date.getUTCFullYear())*12+due.getUTCMonth()-date.getUTCMonth();
            const day=this.shift(c.dueDate.slice(0,7),0)===c.dueDate?31:due.getUTCDate();
            return offset+'|'+day;
        });
        const stable=terms.length>=2&&new Set(terms).size===1;
        let due=this.shift(r.date.slice(0,7),0),reason='당월 말 추정';
        if(stable){
            const [n,d]=terms[0].split('|').map(Number),candidate=this.shift(r.date.slice(0,7),n,d);
            if(n<=6&&candidate>=r.date){due=candidate;reason='거래 이력 추정'}
        }
        return {due,reason,site:sites.size===1?[...sites][0]:''};
    },
    prepare(r,raw,today){
        if(!r.proof)return;
        const t=DirectProof.norm(raw),name=this.norm(r.file);
        if(/단위[:：]?(천|만|백만)원/.test(t)||/수정세금계산서|취소분|마이너스/.test(t)){r.hold=true;return}
        if(r.type==='검토'&&/매출/.test(name)&&!/매입/.test(name)){r.type='청구';r.directionGuess=true}
        if(r.type==='검토'&&r.kind==='거래명세서'&&!/매출|납품서|청구서|플랜트팩토리/.test(name)&&!/(공급자|발행자)[:：]?플랜트팩토리/.test(t)&&!this.norm(r.vendor).includes('플랜트팩토리')){
            r.type='지출';r.directionGuess=true;
        }
        if(!r.date&&r.type==='지출'){r.date=today;r.dateGuess=true}
        if(r.type==='지출'&&r.vendor&&this.norm(r.vendor).includes('플랜트팩토리'))r.type='검토';
    },
    invoice:r=>/계산서/.test(r.kind||r.category||''),
    calculate(month,costs,records,drafts,sale=false){
        const type=sale?'청구':'지출';
        const rows=[],notes=new Map(),paired=new Set(),seen=new Set(),existing=new Set();
        const next=this.shift(month,1).slice(0,7);
        const docKey=r=>[this.norm(r.vendor),r.date,r.amount].join('|');
        for(const c of costs){
            if(!['승인','대기'].includes(c.approvalStatus)||!TradeBook.dateOK(c.date)||!Number.isSafeInteger(+c.amount))continue;
            const payable=c.paymentStatus==='미지급';
            const due=payable?(TradeBook.dateOK(c.dueDate)?c.dueDate:this.shift(c.date.slice(0,7),0)):'';
            rows.push({...c,amount:+c.amount,due,approved:c.approvalStatus==='승인',estimate:payable&&!TradeBook.dateOK(c.dueDate),
                state:!payable?c.paymentStatus||'지급 확인':!TradeBook.dateOK(c.dueDate)?'월말 추정':c.approvalStatus==='승인'?'승인 · 미지급':'승인 대기',ledger:true});
            existing.add(docKey(c));
        }
        const saved=records.filter(x=>x.status!=='ignored'&&!x.linkedId&&x.vendor&&x.category?.startsWith(sale?'매출':'매입')).map(x=>({...x,kind:x.category,amount:x.total,type,stored:true}));
        const all=[...saved,...drafts.filter(x=>x.proof&&!x.saved&&x.type===type)];
        const match=(a,b)=>this.norm(a.vendor)===this.norm(b.vendor)&&a.date.slice(0,7)===b.date.slice(0,7);
        // 같은 달의 거래명세서가 먼저 집계되므로 월 합산 계산서도 중복되지 않는다.
        for(const r of all.sort((a,b)=>Number(this.invoice(a))-Number(this.invoice(b)))){
            if(r.hold||DirectProof.problem({...r,vendor:r.vendor||'미확인'})){notes.set(r,'입력 확인');continue}
            const siteName=typeof AccountingDesk==='undefined'?r.site||r.forecastSite||this.suggest(r,costs).site:AccountingDesk.site(r,sale);
            const key=docKey(r),prior=rows.filter(x=>match(x,r)&&(!siteName||!x.siteName||x.siteName===siteName));
            const other=prior.filter(x=>!x.ledger&&this.invoice(x.source)!==this.invoice(r));
            const pair=other.find(x=>x.amount===r.amount);
            const combined=other.length>1&&other.reduce((n,x)=>n+x.amount,0)===r.amount;
            if(pair||combined){
                notes.set(r,'명세서·계산서 대조 일치 · 한 번만 합산');
                for(const x of pair?[pair]:other)paired.add(x.source);
                continue;
            }
            if((existing.has(key)||seen.has(key))&&prior.some(x=>docKey(x)===key)){notes.set(r,'동일 거래 후보 · 합산 제외');continue}
            if(this.invoice(r)&&prior.some(x=>x.ledger||!this.invoice(x.source))){
                notes.set(r,'같은 달 거래과 대조 필요 · 합산 제외');continue
            }
            if(r.sourceId&&records.some(x=>x.id===r.sourceId)){notes.set(r,'이미 등록된 증빙');continue}
            seen.add(key);
            const suggestion=this.suggest(r,costs),term=r.term||r.forecastDue;
            const due=term==='paid'?'':TradeBook.dateOK(term)?term:suggestion.due;
            const state=term==='paid'?'지급 완료':TradeBook.dateOK(term)?'지급일 지정':suggestion.reason;
            rows.push({source:r,date:r.date,vendor:r.vendor,siteName,amount:r.amount,due,state,estimate:true,approved:false});
        }
        const buy=rows.filter(x=>x.date.startsWith(month)),due=rows.filter(x=>x.due.startsWith(month)),later=rows.filter(x=>x.due.startsWith(next));
        const total=rs=>rs.reduce((s,x)=>s+x.amount,0);
        return {rows,notes,paired,buy,due,later,total,extra:due.filter(x=>!x.ledger||!x.approved||x.estimate)};
    },
    view(month){
        const p=TradeScan.panel;
        const drafts=p?.owner===App.currentUser&&p.company===App.currentUser.companyId?p.rowsData:[];
        return this.calculate(month,Store.getCosts(),this.records,drafts);
    },
    cash(month){
        return this.view(month).extra.map(x=>({date:x.due,site:x.siteName||'미배정',vendor:x.vendor||'거래처 미정',label:'예상 · '+x.state,
            text:x.due+' '+(x.vendor||'')+' 예상 · '+x.state,kind:x.expenseClass,amount:x.amount}));
    }
};
Object.assign(PurchaseFlow,{
    money:n=>Number(n).toLocaleString('ko-KR')+'원',
    paint(box){
        if(!box?.isConnected||box.owner!==App.currentUser||!App.isAdminUser())return;
        const simple=App.currentPage==='costs',zone=box.querySelector('.bo-drop');
        box.classList.toggle('buy-simple',simple);
        let panel=box.querySelector('#buyForecast');
        if(!panel){
            panel=document.createElement('div');panel.id='buyForecast';box.prepend(panel);
            const label=document.createElement('label');label.className='btn btn-primary buy-file';label.htmlFor='tradeFiles';label.textContent='파일 선택';zone.append(label);label.tabIndex=0;label.setAttribute('role','button');label.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();box.querySelector('#tradeFiles').click()}};
        }
        zone.querySelector('h3').textContent=simple?'매입·매출 자료를 끌어 놓으세요':'거래명세서 · 세금계산서 자동 입력';
        zone.querySelector('p').textContent=simple?'PDF · 엑셀 · XML · 사진   |   거래명세서와 세금계산서를 현장별로 자동 분개합니다.':'PDF · Excel · XML · JPG · PNG 파일을 선택하세요. 견적서·기성청구서·제작대장도 지원합니다.';
        panel.hidden=!simple;
        const totals=box.querySelector('#tradeTotals'),review=box.querySelector('#tradeReview');
        if(!simple){totals.hidden=review.hidden=false;return}
        const m=this.month||(this.month=Store.getToday().slice(0,7));
        const d=this.view(m),fmt=this.money;
        const bills=Store.getBillings().filter(b=>b.status!=='취소').map(b=>({...b,
            date:b.billDate,amount:b.billAmount,vendor:MailLedger.vendor(b,true),approvalStatus:'승인'}));
        const sales=this.calculate(m,bills,this.records,box.rowsData,true);
        for(const x of sales.rows){x.sale=true;x.due='';x.state=x.ledger?'청구 등록':'매출 예상'}
        for(const [r,n] of sales.notes)d.notes.set(r,n);
        for(const r of sales.paired)d.paired.add(r);
        d.sales=sales.buy;d.rows.push(...sales.rows);
        AccountingDesk.draw(d,m);
        const focus=panel.querySelector('details[open]')?.dataset.list;
        panel.innerHTML='<div class="bo-row"><h2>경리·자금</h2><input aria-label="거래 기준월" type="month" value="'+m+'"><a href="#inbox">증빙함</a></div><div class="cf-cards buy-cards"></div>';
        panel.querySelector('input').onchange=e=>{if(e.target.value){this.month=e.target.value;this.paint(box)}};
        const cards=panel.querySelector('.buy-cards');
        for(const [k,title,color] of [['buy','이달 매입 예상','var(--accent-primary)'],['sales','이달 매출 예상','var(--accent-success)'],['due','월말까지 나갈 돈','var(--accent-warning)'],['later','다음 달 지급 예상','var(--accent-success)']]){
            const rs=d[k],sum=d.total(rs),ok=d.total(rs.filter(x=>x.approved&&(k==='buy'||!x.estimate)));
            const b=document.createElement('button');b.className='cf-card cf-clickable';b.type='button';
            b.innerHTML='<span class="cf-label">'+title+' · '+rs.length+'건</span><strong class="cf-value" style="color:'+color+'">'+fmt(sum)+'</strong><span class="cf-sub">장부 '+fmt(ok)+' · 미확정 '+fmt(sum-ok)+'</span>';
            const details=document.createElement('details');details.dataset.list=k;details.hidden=true;
            const summary=document.createElement('summary');summary.textContent=title+' 내역 닫기';details.append(summary);
            if(!rs.length)details.append('해당하는 거래가 없습니다.');
            for(const r of rs){
                const line=document.createElement('div');line.className='bo-row';
                line.textContent=[r.vendor||'거래처 확인',r.siteName||(!r.ledger?'현장 미정':'본사'),fmt(r.amount),(r.sale?'매출 ':'매입 ')+r.date,r.due?'지급 '+r.due:'',r.state].filter(Boolean).join('　');
                details.append(line);
            }
            details.ontoggle=()=>{details.hidden=!details.open;b.setAttribute('aria-expanded',String(details.open))};
            b.onclick=()=>{for(const a of panel.querySelectorAll('details[data-list]'))if(a!==details)a.open=false;details.open=!details.open;details.hidden=!details.open};
            if(focus===k){details.hidden=false;details.open=true}
            b.setAttribute('aria-expanded',String(details.open));cards.append(b);panel.append(details);
        }
        const note=document.createElement('small');
        note.textContent='비용 장부와 매입 증빙 기준 · 지급 완료와 홀딩은 지급액에서 제외합니다. 별도 급여·세금·보험료는 대표 홈에서 확인하세요.';
        if(!this.ready&&typeof Sync!=='undefined'&&Sync.MODE==='cloud')note.textContent+=this.error?' 저장 증빙 조회 불가 · 장부와 입력분만 표시합니다.':' 저장 증빙 조회 중…';
        panel.append(note);
        const matches=[...d.notes].filter(([x])=>x.stored&&x.date?.startsWith(m));
        if(matches.length){
            const audit=document.createElement('details'),summary=document.createElement('summary');
            summary.textContent='저장 증빙 대조 · 합산 제외 '+matches.length+'건';audit.append(summary);
            for(const [r,why] of matches){
                const line=document.createElement('div');line.textContent=[r.date,r.vendor,fmt(r.amount),why].join(' · ');audit.append(line);
            }
            panel.append(audit);
        }
        const proof=box.rowsData.filter(r=>r.proof&&r.sourceFile);
        const other=box.rowsData.length!==proof.length;
        totals.hidden=review.hidden=!other&&!box.advanced;
        let edits=box.querySelector('#buyEdits');
        if(!edits){edits=document.createElement('div');edits.id='buyEdits';box.querySelector('#tradeStatus').after(edits)}
        edits.replaceChildren();
        if(!box.rowsData.length)return;
        const supporting=proof.filter(r=>r.multi&&!r.amount&&!r.saved&&proof.some(a=>a.sourceFile===r.sourceFile&&a.amount>0));
        const actions=document.createElement('div');actions.className='bo-row';edits.append(actions);
        const action=(parent,text,fn,primary=false)=>{
            const btn=document.createElement('button');btn.type='button';btn.className='btn '+(primary?'btn-primary':'btn-secondary');btn.textContent=text;btn.onclick=fn;parent.append(btn);return btn;
        };
        const paused=proof.filter(x=>x.note==='사진 인식 대기').length;
        if(paused)action(actions,'사진 '+paused+'쪽 추가 인식',box.readPhotos);
        if(supporting.length)action(actions,(box.showSupport?'접기':'금액 미인식 페이지 보기')+' · '+supporting.length+'쪽',()=>{box.showSupport=!box.showSupport;this.paint(box)});
        const saveable=[];
        for(const r of proof){
            if(!box.showSupport&&!r.editing&&supporting.includes(r))continue;
            const row=d.rows.find(x=>x.source===r),issue=d.notes.get(r),problem=DirectProof.problem(r);
            const section=document.createElement('section');section.row=r;section.className='trade-line';
            const top=document.createElement('div');top.className='bo-row';
            const title=document.createElement('strong');
            title.textContent=(r.type==='청구'?'매출 · ':r.type==='지출'?'매입 · ':'확인 · ')+(r.vendor||r.file)+' · '+(r.amount?fmt(r.amount):'금액 확인');
            const sub=document.createElement('span');
            sub.textContent=r.saved||[issue||problem||'',r.dateGuess?'작성일 추정':r.date,r.directionGuess?'구분 추정':'',row?.due,row?.state,row?.siteName||'미배정',AccountingDesk.account(r,r.type==='청구'),d.paired.has(r)?'세금계산서 대조 일치':'',r.method==='OCR'?'사진 인식값 확인':''].filter(Boolean).join(' · ');
            top.append(title,sub);section.append(top);edits.append(section);
            if(r.saved){const a=document.createElement('a');a.href='#inbox';a.textContent='증빙함에서 확인';top.append(a);continue}
            if(row&&!problem&&!issue&&!r.busy)saveable.push(r);
            const form=document.createElement('div');form.className='bo-row';
            form.hidden=!(problem||r.editing||r.hold);section.append(form);
            action(top,form.hidden?'수정':'접기',e=>{form.hidden=!form.hidden;r.editing=!form.hidden;e.target.textContent=form.hidden?'수정':'접기'});
            action(top,'제외',()=>{box.rowsData=box.rowsData.filter(v=>v!==r);TradeScan.draw(box)});
            const field=(label,k,value,type,opts)=>{
                const l=document.createElement('label'),el=document.createElement(opts?'select':'input');l.textContent=label;
                if(opts)for(const [v,t] of opts)el.add(new Option(t,v));else el.type=type;
                el.value=value??'';el.onchange=()=>{
                    r[k]=type==='number'?(el.value===''?null:Number(el.value)):el.value.trim();
                    if(k==='date')r.dateGuess=false;
                    if(k==='type'){r.directionGuess=false;r.account='';r.term=''}
                    if(k==='term'&&r.term==='custom')r.term=TradeBook.dateOK(r.date)?this.shift(r.date.slice(0,7),0):Store.getToday();
                    if(k==='amount')r.hold=false;
                    r.editing=true;TradeScan.draw(box);
                };
                l.append(el);form.append(l);
            };
            field('거래처','vendor',r.vendor,'text');field('작성일','date',r.date,'date');field('합계(원)','amount',r.amount,'number');
            field('구분','type',r.type,'text',[['지출','매입'],['청구','매출'],['검토','보류']]);
            const sale=r.type==='청구';
            field('계정','account',AccountingDesk.account(r,sale),'text',AccountingDesk.accounts(sale).map(a=>[a,a]));
            if(!sale)field('지급 조건','term',r.term==='paid'?'paid':r.term?'custom':'','text',[['','자동 추정'],['custom','날짜 지정'],['paid','이미 지급']]);
            if(r.term&&r.term!=='paid')field('지급일','term',r.term,'date');
            field('현장','site',r.site||row?.siteName,'text',[['','자동 추천'],['본사','본사'],...Store.getSites().map(x=>[x.name,x.name])]);
            field('공급가액','supply',r.supply,'number');field('세액','tax',r.tax,'number');
            action(form,'이미지 확인',async()=>{const old=section.querySelector('canvas');if(old)return old.remove();try{const c=await DirectProof.image(r);c.style.maxWidth='100%';section.append(c)}catch{alert('미리보기를 만들 수 없습니다. 원본을 확인해주세요.')}});
        }
        if(saveable.length)action(actions,'분개안 저장 · '+saveable.length+'건',async()=>{
            if(box.saving)return;
            box.saving=true;box.inert=true;let saved=0,dup=0,fail=0;
            try{
                for(const r of saveable){
                    const row=d.rows.find(x=>x.source===r);
                    if(!DirectProof.valid(box))break;
                    try{
                        const ok=await DirectProof.store(box,r,{account:AccountingDesk.account(r,row.sale),forecastDue:row.sale?'':r.term||'',forecastSite:row.siteName||''});
                        r.saved=ok?'분개안 저장 완료':'이미 등록된 증빙';if(ok)saved++;else dup++;
                    }catch{fail++}
                }
            }finally{
                box.saving=false;box.inert=false;
                box.querySelector('#tradeStatus').textContent='저장 '+saved+'건 · 기존 '+dup+'건 · 실패 '+fail+'건';
                TradeScan.draw(box);
            }
        },true);
        action(actions,'목록 비우기',()=>{box.rowsData=[];box.querySelector('#tradeStatus').textContent='';TradeScan.draw(box)});
        if(!other)action(actions,box.advanced?'간편 보기':'상세 보기',()=>{box.advanced=!box.advanced;this.paint(box)});
        const tip=document.createElement('small');tip.textContent='저장 전에는 이 탭의 예상액입니다. 저장 시 이미지와 금액이 증빙함에 들어가며 실제 장부는 검토 후 반영됩니다.';actions.append(tip);
    }
});
