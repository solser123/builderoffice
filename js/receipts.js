var Receipts={
    expanded:false,ids:[],
    reset:function(){this.expanded=false;this.ids=[];},
    today:function(){return new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Seoul'});},
    dateField:function(b){
        return '<div class="form-group"><label for="blExpected">잔금 입금 예정일</label><input class="form-control" type="date" id="blExpected" value="'+(TradeBook.dateOK(b.expectedDate)?b.expectedDate:'')+'"><small>미정이면 비워 두세요. 실제 입금일과 별도로 저장됩니다.</small></div>';
    },
    build:function(bills,contracts,today){
        var lookup=new Map(contracts.map(c=>[c.id,c])),groups=new Map(),sites=new Map();
        function blank(){return {bill:0,paid:0,due:0,late:0,unknown:0,next:'',nextAmount:0,extra:0};}
        var total=blank(),planned=0,items=[],future=[];
        bills.forEach(function(b){
            var ct=lookup.get(b.contractId)||{},site=b.siteName||ct.siteName||'현장 미배정',client=b.primeContractor||ct.client||'원청 미등록';
            var bill=Number(b.billAmount)||0,paid=Number(b.paidAmount)||0;
            if(!b.billDate){planned+=bill;future.push({site,client,bill,paid,round:b.round});return;}
            var due=Math.max(0,bill-paid),date=due&&TradeBook.dateOK(b.expectedDate)?b.expectedDate:'';
            var key=JSON.stringify([site,client]);
            if(!groups.has(key))groups.set(key,Object.assign(blank(),{site,client}));
            if(!sites.has(site))sites.set(site,Object.assign(blank(),{site}));
            [total,groups.get(key),sites.get(site)].forEach(r=>{
                r.bill+=bill;r.paid+=paid;r.due+=due;r.extra+=Math.max(0,paid-bill);
                if(!due)return;
                if(!date)r.unknown+=due;
                else if(date<today)r.late+=due;
                else if(!r.next||date<r.next){r.next=date;r.nextAmount=due;}
                else if(r.next===date)r.nextAmount+=due;
            });
            var status=paid>bill?'초과 입금':!due?'입금 완료':!date?'일정 미정':date<today?'기한 경과':date===today?'오늘 입금 예정':'입금 예정';
            items.push({id:b.id,site,client,bill,paid,due,date,status,round:b.round,billDate:b.billDate,paidDate:b.paidDate,credit:paid>bill});
        });
        items.sort((a,b)=>Number(!a.due)-Number(!b.due)||(a.date||'9999').localeCompare(b.date||'9999'));
        return {total,items,planned,future,groups:[...groups.values()].sort((a,b)=>b.due-a.due),sites:[...sites.values()].sort((a,b)=>b.due-a.due)};
    },
    card:function(n){
        return '<button id="receiptsButton" type="button" class="cf-card cf-clickable" aria-expanded="'+this.expanded+'" aria-controls="receiptsReport" onclick="Receipts.toggle()"><span class="cf-label">💰 받을 돈</span><strong class="cf-value">'+ExpenseSheet.money(n)+'</strong><span class="cf-sub">현장별 미수금 '+(this.expanded?'닫기 ↑':'보기 →')+'</span></button>';
    },
    toggle:function(){
        if(!App.isAdminUser())return;
        this.expanded=!this.expanded;
        if(this.expanded)ExpenseSheet.expanded=false;
        App.refreshPage();
        document.getElementById(this.expanded?'receiptsReport':'receiptsButton').focus();
    },
    edit:function(i,pay){
        if(!App.isAdminUser())return;
        var id=this.ids[i],b=Store.getBillings().find(x=>x.id===id);
        if(!b||!/^[a-zA-Z0-9_-]+$/.test(id))return;
        if(pay)return Billings.showPayModal(id);
        App.showModal('<div class="modal-header"><h3>입금 일정 수정</h3></div><div class="modal-body">'+Store.escapeHtml(b.siteName||'현장 미배정')+' · '+Number(b.round||1)+'회차'+this.dateField(b)+'</div><div class="modal-footer"><button class="btn btn-secondary" onclick="App.closeModal()">취소</button><button class="btn btn-primary" id="saveExpected">저장</button></div>');
        document.getElementById('saveExpected').onclick=function(){
            var input=document.getElementById('blExpected');
            if(!App.isAdminUser()||!input.reportValidity())return;
            Store.updateBilling(id,{expectedDate:input.value});App.closeModal();App.refreshPage();
        };
    },
    render:function(){
        if(!App.isAdminUser()||!this.expanded)return '<div hidden id="receiptsReport"></div>';
        var d=this.build(Store.getBillings(),Store.getContracts(),this.today()),t=d.total;
        this.ids=d.items.map(x=>x.id);
        var esc=v=>Store.escapeHtml(String(v||'—')),won=ExpenseSheet.money;
        function table(headers,rows){
            return '<div class="expense-scroll"><table><thead><tr>'+headers.map(h=>'<th>'+h+'</th>').join('')+'</tr></thead><tbody>'+rows.join('')+'</tbody></table></div>';
        }
        function row(values,action){
            return '<tr>'+values.map(v=>'<td>'+esc(v)+'</td>').join('')+(action===undefined?'':'<td>'+action+'</td>')+'</tr>';
        }
        function summary(list,client){
            return table(['현장',...(client?['원청·발주처']:[]),'기성 청구','실입금 누계','미수금','가장 가까운 일정','기한 경과','예정일 미정'],list.map(x=>row([x.site,...(client?[x.client]:[]),won(x.bill),won(x.paid),won(x.due),x.next?x.next+' · '+won(x.nextAmount):'—',won(x.late),won(x.unknown)])));
        }
        var html='<section class="bo-sheet" id="receiptsReport" tabindex="-1"><div class="bo-row"><h2>기성 입금 명세서</h2><a href="#billings">기성 관리</a><button class="btn btn-secondary" onclick="window.print()">인쇄 / PDF</button><button class="btn btn-secondary" onclick="Receipts.toggle()">닫기</button></div>'+
            '<p>'+this.today()+' 기준 · 전체 청구 누계입니다. 계약의 발주처를 기본 원청으로 표시합니다.</p>'+
            '<output>청구 '+won(t.bill)+'　실입금 '+won(t.paid)+'　미수금 '+won(t.due)+'</output>'+
            '<p>기한 경과 '+won(t.late)+'　·　예정일 미정 '+won(t.unknown)+'　·　다음 입금 '+(t.next?t.next+' '+won(t.nextAmount):'일정 없음')+'</p>';
        if(t.extra)html+='<p>초과 입금 '+won(t.extra)+'은 다른 청구의 미수금에서 차감하지 않았습니다.</p>';
        if(!d.items.length)html+='<p>청구일이 등록된 기성이 없습니다.</p>';
        else html+='<h3>현장별 합계</h3>'+summary(d.sites,false)+'<h3>현장별 원청 내역</h3>'+summary(d.groups,true)+
            '<h3>회차별 입금 일정</h3>'+table(['입금 예정일','상태','현장','원청','회차','청구일','청구액','실입금','미수금','기록된 입금일','관리'],d.items.map((x,i)=>row([x.date||(!x.due?'—':'미정'),x.status,x.site,x.client,x.round,x.billDate,won(x.bill),won(x.paid),won(x.due),x.paidDate],x.due?'<button class="btn btn-secondary btn-sm" onclick="Receipts.edit('+i+')">일정 수정</button> <button class="btn btn-primary btn-sm" onclick="Receipts.edit('+i+',true)">입금 등록</button>':'')));
        if(d.future.length)html+='<h3>미청구 · 합계 제외 '+won(d.planned)+'</h3>'+table(['현장','원청','회차','청구 예정액','선입금'],d.future.map(x=>row([x.site,x.client,x.round,won(x.bill),won(x.paid)])));
        return html+'</section>';
    }
};
