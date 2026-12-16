// 월간 계획은 운영 장부에 쓰지 않는다. 원본과 함께 열어야 복원할 수 있다.
var Funds = {
    opening:{}, items:[], sources:[], dirty:false,
    reset:function(){if(typeof FinanceCloud!=="undefined")FinanceCloud.reset();this.opening={};this.items=[];this.sources=[];this.dirty=false;},
    dateOK:function(d){
        return typeof d==='string' && /^\d{4}-\d\d-\d\d$/.test(d) &&
            Number.isFinite(Date.parse(d)) && new Date(d).toISOString().slice(0,10)===d;
    },
    collect:function(m){
        var list=Ledger.data.recurring.map(r=>({
            key:'fixed-'+m+'-'+r.id, label:'고정 '+r.id+'행 '+r.name,site:'본사',
            amount:-(r.amount||0), day:r.day,quarter:r.quarter
        }));
        if(typeof Store!=='undefined' && App.isAdminUser()){
            Store.getCosts().filter(c=>c.approvalStatus==='승인' && c.paymentStatus==='미지급' && c.amount>0).forEach(c=>{
                list.push({key:'cost-'+c.id,label:'승인 비용 '+(c.date||'')+' '+(c.vendor||c.description||''),site:c.siteName||'본사',amount:-Number(c.amount)});
            });
            Store.getBillings().forEach(b=>{
                var due=Number(b.billAmount)-Number(b.paidAmount||0);
                if(due>0)list.push({key:'bill-'+b.id,label:'미수 기성 '+(b.billDate||'')+' '+(b.round||'')+'회',site:b.siteName||'현장 미배정',amount:due});
            });
        }
        return list;
    },
    calculate:function(m){
        var entries=this.items.filter(x=>x.date.slice(0,7)===m);
        Ledger.data.list.forEach(r=>{
            var p=Ledger.plan[r.id];
            if(r.status==='open' && p?.date?.slice(0,7)===m)
                entries.push({date:p.date,site:p.site||'현장 미배정',amount:-r.balance,label:'매입 '+r.id+'행 '+r.vendor});
        });
        entries.sort((a,b)=>a.date.localeCompare(b.date));
        var start=this.opening[m]??null, balance=start, low=start, first=start<0?'월초':'', income=0,out=0;
        var days=new Map(), sites=new Map();
        for(var x of entries){
            if(x.amount>0)income+=x.amount;else out-=x.amount;
            var site=sites.get(x.site)||[0,0];
            site[x.amount>0?0:1]+=Math.abs(x.amount);sites.set(x.site,site);
            days.set(x.date,(days.get(x.date)||0)+x.amount);
        }
        var daily=[];
        for(var [date,net] of days){
            if(balance!==null){
                balance+=net;low=Math.min(low,balance);
                if(balance<0&&!first)first=date;
            }
            daily.push({date,net,balance});
        }
        return {entries,income,out,start,balance,low,first,daily,sites};
    },
    change:function(){this.dirty=true;Ledger.refresh();},
    pick:function(form){
        var x=this.sources[form.elements.source.value];
        form.elements.label.value=x?x.label:'';
        form.elements.site.value=x?x.site:'';
        form.elements.flow.value=x?.amount>0?'in':'out';
        form.elements.amount.value=x?.amount?Math.abs(x.amount):'';
        form.elements.date.value=x?.day?Ledger.month+'-'+String(Math.min(x.day,new Date(Date.UTC(+Ledger.month.slice(0,4),+Ledger.month.slice(5),0)).getUTCDate())).padStart(2,'0'):'';
    },
    add:function(form){
        var v=Object.fromEntries(new FormData(form)), x=this.sources[v.source];
        var item={date:v.date,site:v.site.trim()||'본사',label:v.label.trim(),amount:Number(v.amount)*(v.flow==='in'?1:-1),key:x?.key||''};
        if(!item.label||!this.dateOK(item.date)||item.date.slice(0,7)!==Ledger.month)return alert('계획월에 맞는 날짜와 내역을 입력하세요.');
        if(x && this.items.some(t=>t.key===x.key))return alert('이미 배정된 항목입니다.');
        if(x && !x.day && x.amount!==item.amount)return alert('앱의 비용과 기성은 원본 잔액과 방향을 유지하세요.');
        var all=this.calculate(Ledger.month).entries;
        if(all.some(t=>t.amount===item.amount) && !confirm('계획월에 같은 금액이 있습니다. 중복 여부를 확인하셨나요?'))return;
        this.items.push(item);this.change();
    },
    signature:async function(data){
        var bytes=new TextEncoder().encode(JSON.stringify(data));
        return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),n=>n.toString(16).padStart(2,'0')).join('');
    },
    snapshot:function(){
        return JSON.stringify({plan:Ledger.plan,month:Ledger.month,opening:this.opening,items:this.items});
    },
    save:async function(){
        var data=Ledger.data, snapshot=JSON.stringify({plan:Ledger.plan,month:Ledger.month,opening:this.opening,items:this.items});
        var hash=await this.signature(data);
        if(data!==Ledger.data)return;
        var a=document.createElement('a');
        a.href=URL.createObjectURL(new Blob([JSON.stringify({version:1,hash,...JSON.parse(snapshot)})],{type:'application/json'}));
        a.download='중앙경리-'+Ledger.month+'-계획.json';a.click();
        setTimeout(()=>URL.revokeObjectURL(a.href),2000);
        if(snapshot===JSON.stringify({plan:Ledger.plan,month:Ledger.month,opening:this.opening,items:this.items})){
            this.dirty=false;Ledger.refresh();
        }
    },
    restore:async function(input){
        var file=input.files[0],data=Ledger.data;if(!file)return;
        try{
            if(file.size>5000000)throw Error();
            var obj=JSON.parse(await file.text());
            if(obj.version!==1||obj.hash!==await this.signature(data))throw Error();
            if(!input.isConnected||data!==Ledger.data)return false;
            return this.applyPlan(obj,false);
        }catch(e){alert('원본 대장 또는 계획 파일이 일치하지 않습니다. 기존 계획을 유지합니다.');}
        finally{input.value='';}
    },
    applyPlan:function(obj,cloud){
            var data=Ledger.data;
            var num=v=>Number.isSafeInteger(v)&&Math.abs(v)<=9999999999999;
            var str=v=>typeof v==='string'&&v.length<=500;
            if(!this.dateOK(obj.month+'-01')||!Array.isArray(obj.items)||obj.items.length>10000)throw Error();
            var plan={},opening={},keys=new Set();
            for(var [id,p] of Object.entries(obj.plan)){
                if(!data.list.some(r=>String(r.id)===id&&r.status==='open')||
                    (p.date!=null&&p.date!==''&&!this.dateOK(p.date))||(p.site!=null&&!str(p.site)))throw Error();
                plan[id]={date:p.date||'',site:p.site||''};
            }
            for(var [m,v] of Object.entries(obj.opening)){
                if(!this.dateOK(m+'-01')||!num(v))throw Error();
                opening[m]=v;
            }
            for(var t of obj.items){
                if(!this.dateOK(t.date)||!str(t.key)||!str(t.site)||!str(t.label)||!num(t.amount)||!t.amount||keys.has(t.key))throw Error();
                if(t.key)keys.add(t.key);
            }
            if(this.dirty&&!confirm('현재 변경 사항을 불러온 계획으로 교체할까요?'))return;
            if(!cloud && typeof FinanceCloud!=="undefined")FinanceCloud.reset();
            Ledger.plan=plan;Ledger.month=obj.month;this.items=obj.items;this.opening=opening;this.dirty=false;Ledger.refresh();return true;
    },
    view:function(esc,fmt){
        var m=Ledger.month,c=this.calculate(m),money=v=>v===null?'월초 잔액 필요':fmt(v)+'원';
        this.sources=this.collect(m);
        var names=typeof Store==='undefined'?[]:Store.getSites().map(s=>s.name);
        var stale=this.items.filter(t=>t.date.startsWith(m)&&/^(bill|cost)-/.test(t.key)&&!this.sources.some(x=>x.key===t.key&&x.amount===t.amount));
        return `<datalist id="fundSites">${names.map(s=>'<option value="'+esc(s)+'"></option>').join('')}</datalist>
${typeof FinanceCloud!=="undefined"?FinanceCloud.view():""}<div class="box flex"><button onclick="Funds.save()">전체 월 계획 파일 저장</button><label>계획 복원 <input type="file" accept=".json" onchange="Funds.restore(this)"></label>
${this.dirty?'저장하지 않은 변경 있음':'같은 엑셀 대장을 연 뒤 복원하세요.'}</div>
<div class="box"><div class="flex"><strong>${m} 자금 계획</strong><form onsubmit="Funds.setOpening(this);return false">월초 잔액(원) <input type="number" min="-9999999999999" max="9999999999999" name="start" value="${c.start??''}" placeholder="잔액 입력"><button>적용</button></form></div>
<div class="flex cards"><div>예상 입금<strong>${money(c.income)}</strong></div><div>예상 지급<strong>${money(c.out)}</strong></div><div>월말 예상<strong>${money(c.balance)}</strong></div></div>
<div class="box warn">${c.start===null?'월초 잔액을 입력하면 부족일을 계산합니다.':c.first?'첫 부족 '+c.first+'　최대 부족액 '+money(-c.low):'계획상 부족 없음'}　일 마감 기준이며 미배정 항목은 제외됩니다.
${stale.length?'원본 금액이나 상태가 달라진 계획 '+stale.length+'건이 포함되어 있습니다. 다시 확인하세요.':''}</div>
<form class="flex" onsubmit="Funds.add(this);return false">
<select name="source" aria-label="계획 출처" onchange="Funds.pick(this.form)"><option value="">직접 입력</option>${this.sources.map((x,i)=>`<option value="${i}" ${this.items.some(t=>t.key===x.key)?'disabled':''}>${esc(x.site)} / ${esc(x.label)} ${x.quarter?'분기 확인':''} ${x.amount?money(Math.abs(x.amount)):'금액 입력'}</option>`).join('')}</select>
<input name="label" required maxlength="500" placeholder="급여, 세금, 공사대금 등"><input list="fundSites" name="site" maxlength="500" placeholder="현장 또는 본사">
<input name="date" type="date" required aria-label="계획일"><select name="flow" aria-label="입출금"><option value="out">지급</option><option value="in">입금</option></select>
<input name="amount" type="number" min="1" max="9999999999999" required placeholder="금액(원)"><button>계획에 추가</button></form>
고정지출과 앱의 미지급 비용 및 미수 기성은 선택한 건만 포함합니다. 실제 지급이나 결재 상태는 바뀌지 않습니다.</div>
${c.entries.length?`<div class="box"><strong>현장별 자금 합계</strong><table><tr><th>현장</th><th>입금</th><th>지급</th><th>순증감</th></tr>${Array.from(c.sites,([s,v])=>`<tr><td>${esc(s)}</td><td>${fmt(v[0])}</td><td>${fmt(v[1])}</td><td>${fmt(v[0]-v[1])}</td></tr>`).join('')}</table>
<strong>일별 예상 잔액</strong><table><tr><th>일자</th><th>순증감</th><th>마감 잔액</th></tr>${c.daily.map(d=>`<tr class="${d.balance<0?'warn':''}"><td>${d.date}</td><td>${money(d.net)}</td><td>${money(d.balance)}</td></tr>`).join('')}</table>
<strong>계획 내역</strong><table>${c.entries.map(x=>`<tr><td>${x.date}</td><td>${esc(x.site)}</td><td>${esc(x.label)}</td><td>${money(x.amount)}</td><td>${this.items.includes(x)?'<button onclick="Funds.items.splice('+this.items.indexOf(x)+',1);Funds.change()">계획 제외</button>':'대장에서 날짜 변경'}</td></tr>`).join('')}</table></div>`:''}`;
    },
    setOpening:function(form){
        var v=form.elements.start.value;
        if(v==='')delete this.opening[Ledger.month];else this.opening[Ledger.month]=Number(v);
        this.change();
    }
};
window.addEventListener('beforeunload',function(e){if(Funds.dirty){e.preventDefault();e.returnValue='';}});
