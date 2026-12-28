// 납품일·청구일·입금일·원가 발생일은 각각 독립된 기간 기준이다.
var VendorReport={
    period:'',monthly:false,client:'',detail:-1,
    reset(){this.current=[];this.total=null;this.period='';this.monthly=false;this.client='';this.detail=-1},
    fields:['delivery','bill','paid','due','labor','material','plating','shipping','other','cost','net','after'],
    labels:['순납품액','청구액','실입금','월말 미수','인건비','자재비','도금비','운송비','기타 원가','총원가','납품 − 원가','입금 − 원가'],
    build(book,bills,period,monthly,client='',payments=b=>Store.paymentRows(b)){
        const groups=new Map(),names=new Map(book.clients.map(c=>[c.id,c.name]));
        const scope=d=>!!d&&d.slice(0,7)<=period&&(!monthly||d.startsWith(period));
        const linked=new Map();
        for(const b of bills){
            if(!b.jobId)continue;
            if(!linked.has(b.jobId))linked.set(b.jobId,[]);
            linked.get(b.jobId).push(b);
        }
        const blank=name=>({...Object.fromEntries(this.fields.map(k=>[k,0])),name,unknown:0,undated:0,estimated:0,missing:[],jobs:[],entries:[]});
        const total=blank('합계');
        for(const j of book.jobs){
            if(client&&client!==j.client||j.start?.slice(0,7)>period)continue;
            const item=blank(j.number+'-'+j.line+' · '+j.title);
            const events=OperationBook.active(j).filter(e=>e.date?.slice(0,7)<=period);
            let units=0;
            const add=(k,d,title,value)=>{
                if(value!==null)item[k]+=value;
                item.entries.push([d,title,value]);
            };
            for(const e of events.slice().sort((a,b)=>a.date.localeCompare(b.date))){
                if(e.kind==='출하'||e.kind==='반품'){
                    const sign=e.kind==='출하'?1:-1;
                    const before=units;
                    units=Math.round((units+sign*e.qty)*1000)/1000;
                    if(!scope(e.date))continue;
                    let v=null,mark='';
                    if(Number.isSafeInteger(e.deliveryValue)&&e.deliveryValue>=0)v=sign*e.deliveryValue;
                    else if(Number.isFinite(j.sales)&&j.qty>0){
                        v=Math.round(j.sales*units/j.qty)-Math.round(j.sales*before/j.qty);
                        item.estimated++;mark=' · 수량 비례 추정';
                    }else item.unknown++;
                    add('delivery',e.date,e.kind+' '+e.qty+j.unit+' · '+e.desc+mark,v);
                }else if(e.category&&scope(e.date)){
                    const key=({노무:'labor',인건비:'labor',재료:'material',자재비:'material',도금:'plating',도금비:'plating',운송:'shipping',운송비:'shipping'})[e.category]||'other';
                    add(key,e.date,e.category+' · '+e.desc,+e.amount);
                    item.cost+=+e.amount;
                }
            }
            for(const b of linked.get(j.id)||[]){
                if(!b.billDate)continue;
                const label=(b.round||'-')+'회차';
                if(scope(b.billDate))add('bill',b.billDate,label+' 청구',+b.billAmount);
                let received=0;
                for(const p of payments(b)){
                    if(!p.date){item.undated++;continue}
                    if(p.date.slice(0,7)<=period)received+=p.amount;
                    if(scope(p.date))add('paid',p.date,label+' 입금'+(p.amount<0?' 정정':''),p.amount);
                }
                if(b.billDate.slice(0,7)<=period)item.due+=Math.max(0,+b.billAmount-received);
            }
            if(monthly&&!item.entries.length&&!item.due&&!item.undated)continue;
            item.missing=OperationsAudit.missingCosts({...j,events});
            if(!groups.has(j.client))groups.set(j.client,blank(names.get(j.client)||'업체 확인 필요'));
            const g=groups.get(j.client);
            g.jobs.push({...item,id:j.id});
            for(const target of [g,total]){
                for(const k of [...this.fields.slice(0,10),'unknown','undated','estimated'])target[k]+=item[k];
                target.missing=[...new Set([...target.missing,...item.missing])];
            }
        }
        for(const row of [...groups.values(),total]){
            if(row.unknown)row.delivery=null;
            if(row.undated)row.due=row.paid=null;
            row.net=row.delivery===null?null:row.delivery-row.cost;
            row.after=row.paid===null?null:row.paid-row.cost;
        }
        return {rows:[...groups.values()],total};
    },
    view(){
        if(!App.isAdminUser())return '';
        const head='<section class="bo-sheet vr" id="vendorReport"><div class="bo-row"><h2>업체별 납품과 수익</h2>';
        if(!Ops.state||Ops.user!==App.currentUser)return head+'<button class="btn btn-secondary" onclick="Ops.load()">관리대장 조회</button></div><p>대표·관리자 전용 · 회사 대장에 연결한 주문 기준</p></section>';
        const period=this.period||(this.period=Store.getToday().slice(0,7));
        const book=Ops.state;
        const bills=Store.getBillings(),ids=new Set(book.jobs.map(j=>j.id));
        const {rows,total}=this.build(book,bills,period,this.monthly,this.client);
        const unmatched=bills.filter(b=>b.billDate&&b.billDate.slice(0,7)<=period&&(!this.monthly||b.billDate.startsWith(period))&&!ids.has(b.jobId));
        const E=Ops.esc,M=Ops.money;
        const format=n=>n==null?'확인 필요':n.toLocaleString('ko-KR');
        const chip=(key,label)=>'<div><small>'+label+'</small><strong class="'+(total[key]<0?'loss':'')+'">'+M(total[key])+'</strong></div>';
        let html=head+'<input type="month" aria-label="업체 수지 기준월" value="'+period+'" onchange="if(this.value)VendorReport.change(0,this.value)">'+
            '<select aria-label="집계 기준" onchange="VendorReport.change(1,this.value)">'+Ops.option([['all','선택 월까지 누계'],['month','선택 월만']],this.monthly?'month':'all')+'</select>'+
            '<select aria-label="수지 거래처" onchange="VendorReport.change(2,this.value)">'+Ops.option([['','전체 업체'],...book.clients.map(c=>[c.id,c.name])],this.client)+'</select>'+
            '<button class="btn btn-secondary" onclick="Ops.load()">다시 조회</button><a href="#operations">제작·납품 →</a></div>';
        if(unmatched.length)html+='<p class="vr-warn">회사 전체 · 주문 미연결 청구 '+unmatched.length+'건 '+M(unmatched.reduce((s,b)=>s+Number(b.billAmount),0))+' 제외　<a href="#billings">기성 관리에서 확인</a></p>';
        if(!rows.length)return html+'<p>해당 기간의 주문이 없습니다. 제작·납품에서 업체와 주문을 등록하세요.</p></section>';
        html+='<div class="vr-cards">'+chip('delivery','출하 − 반품')+chip('bill','기성 청구')+chip('paid','실제 입금')+chip('cost','투입 원가')+chip('net','납품 기준 잔액')+chip('after','입금 기준 잔액')+'</div>';
        html+='<p>원 단위 · 납품은 공급가액, 청구·입금은 장부 금액입니다. 본사 공통비와 미배분 원가는 제외됩니다. 입금 기준 잔액은 통장 잔액과 다릅니다.</p>';
        if(total.estimated||total.missing.length||total.unknown||total.undated)html+='<p class="vr-warn">잠정 집계 · '+[total.estimated?'수량 비례 추정 '+total.estimated+'건':'',total.unknown?'납품액 확인 필요 '+total.unknown+'건':'',total.undated?'입금일 누락 '+total.undated+'건':'',total.missing.length?'원가 미배분 업체 있음':''].filter(Boolean).join(' / ')+'</p>';
        if(this.monthly)html+='<p>선택한 달에 발생한 납품·청구·입금·원가만 비교합니다. 미수는 이전 달 이월분을 포함한 월말 기준입니다.</p>';
        const cols=['delivery','bill','paid','due','cost','net','after'];
        const values=r=>cols.map(k=>'<td data-col="'+this.labels[this.fields.indexOf(k)]+'" class="'+(r[k]<0?'loss':'')+'">'+format(r[k])+'</td>').join('');
        html+='<div class="vr-table"><table><thead><tr><th>업체 / 주문 내역</th>'+cols.map(k=>'<th>'+this.labels[this.fields.indexOf(k)]+'</th>').join('')+'</tr></thead><tbody>';
        rows.forEach((r,i)=>{
            html+='<tr><th><button aria-expanded="'+(this.detail===i)+'" onclick="VendorReport.change(3,'+i+')">'+(this.detail===i?'▾ ':'▸ ')+E(r.name)+'</button></th>'+values(r)+'</tr>'+
                '<tr><td colspan="8" class="vr-costs">'+this.fields.slice(4,9).map((k,a)=>'<span>'+this.labels[a+4]+' <b>'+format(r[k])+'</b></span>').join('')+'</td></tr>';
            const alerts=[r.estimated?'납품액 추정 '+r.estimated+'건':'',r.unknown?'납품 금액 누락 '+r.unknown+'건':'',r.undated?'입금일 누락 '+r.undated+'건':'',r.missing.length?'배분 확인 · '+r.missing.join(', '):''].filter(Boolean);
            if(alerts.length)html+='<tr><td colspan="8" class="vr-warn">'+E(alerts.join('　'))+'</td></tr>';
            if(i===this.detail)r.jobs.forEach((j,index)=>{
                html+='<tr><td colspan="8" class="vr-detail"><b>'+E(j.name)+'</b>　<button onclick="VendorReport.openJob('+i+','+index+')">원가·출하 관리 →</button><p>납품 '+M(j.unknown?null:j.delivery)+' · 청구 '+M(j.bill)+' · 입금 '+M(j.undated?null:j.paid)+' · 원가 '+M(j.cost)+' · 납품 잔액 '+M(j.unknown?null:j.delivery-j.cost)+'</p>'+
                    j.entries.sort((a,b)=>a[0].localeCompare(b[0])).map(([d,title,n])=>'<div>'+E(d+'　'+title)+'　<b>'+M(n)+'</b></div>').join('')+'</td></tr>';
            });
        });
        this.current=rows;this.total=total;
        return html+'<tr><th>합계</th>'+values(total)+'</tr></tbody></table></div><small>납품액을 비우면 승인 공급가액을 수량 비율로 나눈 추정치입니다. 업체명을 누르면 근거를 볼 수 있습니다. 누락된 비용은 원가 배분에서 확인하세요.</small> <button class="btn btn-secondary" onclick="VendorReport.exportSheet()">업체별 엑셀</button></section>';
    },
    change(k,v){
        this.detail=k===3&&this.detail!==v?v:-1;
        if(k===0)this.period=v;
        if(k===1)this.monthly=v==='month';
        if(k===2)this.client=v;
        document.getElementById('vendorReport').outerHTML=this.view();
    },
    openJob(i,j){Ops.selected=this.current[i].jobs[j].id;Ops.filter='';Ops.month=this.period;App.navigate('operations')},
    async exportSheet(){
        if(!App.isAdminUser()||Ops.user!==App.currentUser)return;
        const rows=[['업체',...this.labels,'수량 비례 추정 건수','납품액 미확인 건수','입금일 미확인 건수','배분 확인']];
        for(const r of [...this.current,this.total])rows.push([r.name,...this.fields.map(k=>r[k]??'확인 필요'),r.estimated,r.unknown,r.undated,r.missing.join(', ')]);
        if(!window.XLSX)await TimeSheet.script('xlsx.full.min.js');
        const book=XLSX.utils.book_new(),sheet=XLSX.utils.aoa_to_sheet(rows);
        sheet['!cols']=rows[0].map((_,i)=>({wch:i===0||i===16?32:19}));
        XLSX.utils.book_append_sheet(book,sheet,'업체별 수지');
        XLSX.writeFile(book,'업체별수지_'+this.period+(this.monthly?'_당월':'_누계')+'.xlsx');
    }
};
