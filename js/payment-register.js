// 급여가 포함된 지출대장은 대표·관리자 전용 경리 문서에 저장한다.
var PaymentRegister={
    key:'0ffb862d21847ceca011174b8f2cf9ecbb2f60f047d35d9f5ffae4ebb17e5cfb',rows:[],
    reset(){this.stop?.();this.stop=null;this.user=null;this.rows=[];this.error=false},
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
    async change(r,status){
        const u=this.user,ref=this.ref;
        if(!u||u!==App.currentUser||!App.isAdminUser()||!['확인 대기','미지급','지급 완료'].includes(status))throw Error();
        await FB.transaction(async tx=>{
            const snap=await tx.get(ref),old=snap.data(),data=JSON.parse(old.payload);
            const x=data.rows.find(i=>i.id===r.id);
            if(u!==App.currentUser||!App.isAdminUser()||!x||x.status!==r.status||x.amount!==r.amount)throw Error();
            x.status=status;x.changedAt=new Date().toISOString();x.changedBy=u.uid;
            tx.set(ref,{revision:old.revision+1,editor:u.uid,updatedAt:FB.serverTimestamp(),payload:JSON.stringify(data)});
        });
    },
    html(m,home=false){
        const rows=this.month(m);
        if(this.error)return '<p>지출대장 조회 실패 · 권한과 연결 상태를 확인하세요.</p>';
        if(!rows.length)return '';
        const esc=Store.escapeHtml,fmt=PurchaseFlow.money,sum=a=>fmt(a.reduce((n,x)=>n+x.amount,0));
        const statuses=['확인 대기','미지급','지급 완료'];
        const totals=statuses.map(k=>k+' '+sum(rows.filter(r=>r.status===k))).join('　·　');
        let h='<section class="bo-sheet"><div class="bo-row"><h3>'+m+' 지출대장 · '+rows.length+'건</h3><strong>'+sum(rows)+'</strong></div><p>'+totals+'</p>';
        if(home)return h+'<a href="#costs" onclick="PurchaseFlow.month=OwnerCash.month">통합 경리에서 지급 확인 →</a></section>';
        h+='<small>원본 기준일은 실제 지급일과 다를 수 있습니다. 미지급만 월말 지출 예상에 포함합니다. 지급 상태 변경은 송금이나 세무 전표를 생성하지 않습니다.</small>';
        for(const k of new Set(rows.map(r=>r.kind))){
            const part=rows.filter(r=>r.kind===k);
            h+='<details><summary style="cursor:pointer;padding:12px 0;font-weight:700">'+esc(k)+'　'+part.length+'건　'+sum(part)+'</summary>';
            for(const r of part)h+='<div class="bo-row" style="padding:6px 0"><small>'+esc(r.date)+' · '+esc(r.sheet)+' 시트 '+Number(r.line)+'행</small><span>'+esc(r.name)+' '+esc(r.note||'')+'</span><strong>'+fmt(r.amount)+'</strong><select aria-label="지급 상태" data-index="'+rows.indexOf(r)+'">'+statuses.map(s=>'<option '+(r.status===s?'selected':'')+'>'+s+'</option>').join('')+'</select></div>';
            h+='</details>';
        }
        return h+'</section>';
    },
    draw(m){
        const root=document.getElementById('paymentsRegister');if(!root)return;
        const opened=[...root.querySelectorAll('details')].map(d=>d.open);
        root.innerHTML=this.html(m);
        root.querySelectorAll('details').forEach((d,i)=>d.open=!!opened[i]);
        const rows=this.month(m);
        root.onchange=async e=>{
            const el=e.target,r=rows[el.dataset.index];if(!r)return;
            const next=el.value;el.value=r.status;
            if(!confirm(r.name+' '+PurchaseFlow.money(r.amount)+' · '+next+' 상태로 변경할까요?'))return;
            el.disabled=true;
            try{await this.change(r,next)}catch{alert('저장 실패 · 변경 내역과 권한을 확인하세요.')}finally{el.disabled=false}
        };
    }
};
