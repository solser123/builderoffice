// 급여가 포함된 지출대장은 대표·관리자 전용 경리 문서에 저장한다.
var PaymentRegister={
    key:'0ffb862d21847ceca011174b8f2cf9ecbb2f60f047d35d9f5ffae4ebb17e5cfb',rows:[],
    reset(){document.getElementById("payDialog")?.close();this.stop?.();this.stop=null;this.user=null;this.rows=[];this.error=false},
    connect(){
        const u=App.currentUser;
        if(this.user===u&&App.isAdminUser())return;
        this.reset();
        if(!App.isAdminUser()||!u.companyId||Sync.MODE!=='cloud')return;
        this.user=u;
        this.ref=FB.doc('financeCompanies/'+u.companyId+'/plans',this.key);
        const update=(snap)=>{
            if(this.user!==u||App.currentUser!==u||!App.isAdminUser()||snap?.metadata.fromCache)return;
            this.error=!snap;
            this.rows=snap?.exists()?JSON.parse(snap.data().payload).rows:[];
            if(App.currentPage==='dashboard')App.refreshPage();
            if(App.currentPage==='costs')this.draw(PurchaseFlow.month);
        };
        this.stop=FB.onSnapshot(this.ref,{includeMetadataChanges:true},update,()=>update(null));
    },
    month(m){return this.user&&this.user===App.currentUser&&App.isAdminUser()?this.rows.filter(r=>r.date.startsWith(m)):[]},
    today(){return new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul'}).format(new Date())},
    events(r){
        return r.payments??(r.status==='지급 완료'?[{amount:r.amount,date:'',memo:'이전 지급 완료 기록'}]:[]);
    },
    paid(r){return this.events(r).reduce((s,p)=>s+(p.voided?0:p.amount),0)},
    left(r){return r.amount-this.paid(r)},
    apply(r,action,uid){
        const now=new Date().toISOString(),left=this.left(r);
        r.payments=this.events(r);
        if(action.type==='pay'){
            const {amount,date,memo=''}=action;
            if(!Number.isSafeInteger(amount)||amount<=0||amount>left||!TradeBook.dateOK(date)||date>this.today()||memo.length>120)throw Error('invalid');
            r.payments.push({date,amount,memo,at:now,by:uid,previous:r.status});
        }else if(action.type==='void'){
            const p=r.payments[action.index];
            if(!p||p.voided)throw Error('invalid');
            p.voided=now;p.voidedBy=uid;
            r.status=p.previous||'확인 대기';
        }else if(['확인 대기','미지급'].includes(action.type)&&!this.paid(r))r.status=action.type;
        else throw Error('invalid');
        const paid=this.paid(r);
        r.status=paid===r.amount?'지급 완료':paid?'일부 지급':r.status==='확인 대기'?'확인 대기':'미지급';
        r.changedAt=now;r.changedBy=uid;
    },
    async change(r,action){
        const u=this.user,ref=this.ref;
        if(!u||u!==App.currentUser||!App.isAdminUser())throw Error();
        await FB.transaction(async tx=>{
            const snap=await tx.get(ref),old=snap.data(),data=JSON.parse(old.payload);
            const x=data.rows.find(i=>i.id===r.id);
            if(u!==App.currentUser||!App.isAdminUser()||!x||JSON.stringify(x)!==JSON.stringify(r))throw Error('stale');
            this.apply(x,action,u.uid);
            tx.set(ref,{revision:old.revision+1,editor:u.uid,updatedAt:FB.serverTimestamp(),payload:JSON.stringify(data)});
        });
    },
    html(m,home=false){
        const rows=this.month(m);
        if(this.error)return '<p>지출대장 조회 실패 · 권한과 연결 상태를 확인하세요.</p>';
        if(!rows.length)return '';
        const esc=Store.escapeHtml,fmt=PurchaseFlow.money;
        const sum=(a,f)=>a.reduce((n,x)=>n+f(x),0);
        const total=sum(rows,x=>x.amount),paid=sum(rows,x=>this.paid(x)),pending=sum(rows.filter(x=>x.status==='확인 대기'),x=>x.amount);
        let h='<section class="bo-sheet pay-sheet"><h3>'+m+' 지출대장 · '+rows.length+'건</h3><div class="pay-summary">'+
            [['전체 금액',total],['지급 누계',paid],['남은 금액',total-paid],['확인 대기',pending]].map(([t,v])=>'<div>'+t+'<strong>'+fmt(v)+'</strong></div>').join('')+
            '</div><small>남은 금액에는 확인 대기가 포함됩니다. 미지급으로 확인한 잔액은 '+fmt(total-paid-pending)+'입니다.</small>';
        if(home)return h+' <a href="#costs/'+m+'">지급 내역 보기 →</a></section>';
        h+='<div class="bo-row"><input type="search" placeholder="이름·항목 검색" aria-label="지출 검색"><select aria-label="지급 상태 필터">'+['전체','잔액 있음','확인 대기','미지급','일부 지급','지급 완료'].map(k=>'<option>'+k+'</option>').join('')+'</select></div><small>전액 체크 시 오늘 날짜로 잔액을 기록합니다. 다른 날짜는 지급 입력에서 선택하세요. 실제 송금은 이루어지지 않습니다.</small>';
        for(const k of new Set(rows.map(r=>r.kind))){
            const part=rows.filter(r=>r.kind===k);
            h+='<details><summary>'+esc(k)+' · '+part.length+'건　지급 '+fmt(sum(part,x=>this.paid(x)))+'　잔액 '+fmt(sum(part,x=>this.left(x)))+'</summary>';
            for(const r of part){
                const left=this.left(r),count=this.events(r).length;
                h+='<div class="pay-line" data-index="'+rows.indexOf(r)+'"><div><b>'+esc(r.name)+'</b><small>'+r.status+' · '+Number(r.line)+'행</small></div>'+
                    '<div>전체 <b>'+fmt(r.amount)+'</b></div><div>지급 <b>'+fmt(this.paid(r))+'</b></div><div>잔액 <b>'+fmt(left)+'</b></div>'+
                    '<div>'+(left?'<label><input type="checkbox"> 전액</label>':'<b>✓ 완료</b>')+
                    '<button type="button" class="btn btn-secondary btn-sm">'+(left?'지급 입력':'내역')+(count?' · '+count+'건':'')+'</button></div></div>';
            }
            h+='</details>';
        }
        return h+'<p hidden>조건에 맞는 지출이 없습니다.</p></section>';
    },
    async save(r,action,el){
        if(el.disabled)return;
        el.disabled=true;
        try{
            await this.change(r,action);
            document.getElementById('payDialog')?.close();
            App.showToast('지출대장에 기록했습니다.','success');
        }catch{
            alert('저장하지 못했습니다. 금액과 최신 지급 내역을 확인하세요.');
        }finally{el.disabled=false}
    },
    open(r){
        const dlg=document.createElement('dialog'),fmt=PurchaseFlow.money,esc=Store.escapeHtml,left=this.left(r);
        dlg.id='payDialog';dlg.className='bo-sheet';
        dlg.innerHTML='<button type="button" class="btn btn-secondary" style="float:right">닫기</button><h3>'+esc(r.name)+'</h3><small>'+esc(r.date)+' · 원본 '+Number(r.line)+'행 '+esc(r.note||'')+'</small><p>전체 '+fmt(r.amount)+' · 지급 '+fmt(this.paid(r))+' · 잔액 '+fmt(left)+'</p>'+
        (left?'<form><label>지급일<input class="form-control" type="date" required value="'+this.today()+'" max="'+this.today()+'"></label><label>이번 지급액 (원)<input class="form-control" required inputmode="numeric" placeholder="금액 입력"></label><label>메모<input class="form-control" maxlength="120" placeholder="예) 1차 지급"></label><p role="status"></p><button class="btn btn-primary">지급 기록 저장</button></form>':'')+
        (left===r.amount?'<button class="btn btn-secondary" data-state>'+(r.status==='확인 대기'?'미지급으로 확인':'확인 대기로 되돌리기')+'</button>':'')+
        '<h4>지급 이력</h4>';
        dlg.querySelector('button').onclick=()=>dlg.close();
        dlg.onclose=()=>dlg.remove();
        const state=dlg.querySelector('[data-state]');
        if(state)state.onclick=()=>this.save(r,{type:r.status==='확인 대기'?'미지급':'확인 대기'},state);
        const form=dlg.querySelector('form');
        if(form){
            const [date,input,memo]=form.querySelectorAll('input'),out=form.querySelector('p');
            const value=()=>/^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(input.value.trim())?Number(input.value.replaceAll(',','')):0;
            input.oninput=()=>{const n=value();out.textContent=n>0&&n<=left?'이번 지급 후 잔액 '+fmt(left-n):'1원부터 '+fmt(left)+'까지 입력하세요.'};
            form.onsubmit=e=>{
                e.preventDefault();input.oninput();const amount=value();
                if(amount>0&&amount<=left)this.save(r,{type:'pay',amount,date:date.value,memo:memo.value.trim()},form.querySelector('button'));
            };
        }
        if(!this.events(r).length)dlg.append('아직 지급 내역이 없습니다.');
        this.events(r).forEach((p,index)=>{
            const row=document.createElement('p');
            row.textContent=[p.date||'일자 미상',fmt(p.amount),p.memo,p.voided?'기록 취소 · '+new Date(p.voided).toLocaleDateString('ko-KR'):''].filter(Boolean).join(' · ');
            if(!p.voided){
                const b=document.createElement('button');b.className='btn btn-secondary btn-sm';b.textContent='기록 취소';
                b.onclick=()=>{if(confirm(fmt(p.amount)+' 지급 기록을 취소하고 잔액을 복원할까요?'))this.save(r,{type:'void',index},b)};
                row.append(' ',b);
            }
            dlg.append(row);
        });
        document.body.append(dlg);dlg.showModal();
    },
    draw(m){
        const root=document.getElementById('paymentsRegister');if(!root)return;
        const opened=[...root.querySelectorAll('details')].map(d=>d.open);
        const q=root.querySelector('input[type=search]')?.value||'',status=root.querySelector('select')?.value||'전체';
        root.innerHTML=this.html(m);
        const rows=this.month(m);if(!rows.length||this.error)return;
        const search=root.querySelector('input[type=search]'),filter=root.querySelector('select');
        search.value=q;filter.value=status;
        const apply=()=>{
            let matches=0;
            root.querySelectorAll('details').forEach((d,i)=>{
                let visible=0;
                for(const line of d.querySelectorAll('.pay-line')){
                    const r=rows[line.dataset.index],term=search.value.trim();
                    line.hidden=!(r.name+' '+r.kind).includes(term)||!(filter.value==='전체'||filter.value===r.status||filter.value==='잔액 있음'&&this.left(r)>0);
                    if(!line.hidden)visible++;
                }
                matches+=visible;d.hidden=!visible;
                d.open=!!search.value||filter.value!=='전체'||(opened[i]??i===0);
            });
            root.querySelector('.pay-sheet>p').hidden=!!matches;
        };
        search.oninput=filter.onchange=apply;apply();
        root.onclick=e=>{
            const el=e.target,line=el.closest('.pay-line');if(!line)return;
            const r=rows[line.dataset.index];
            if(el.tagName==='BUTTON')this.open(r);
            if(el.type==='checkbox'){
                el.checked=false;
                this.save(r,{type:'pay',date:this.today(),amount:this.left(r),memo:'잔액 전액 지급'},el);
            }
        };
    }
};