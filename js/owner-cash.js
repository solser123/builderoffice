var OwnerCash={
    month:'', overrides:{},
    reset:function(){this.month='';this.overrides={};},
    labels:['월초 잔액','입금 예정','미지급금·기타 지출','실지급 급여','세금','보험료','퇴직급여 등'],
    compute:function(month){
        var y=+month.slice(0,4),m=+month.slice(5),plan=Ledger.data?Funds.calculate(month):null;
        var people=new Map(Store.getPersonnel().map(p=>[p.id,p]));
        var days=Store.getMonthlyTonghabDaily(y,m),pay=0,missing=0;
        Object.keys(days).forEach(function(id){
            var p=people.get(id),work=Object.keys(days[id]).filter(k=>Number(k)>=1&&Number(k)<=31).map(k=>days[id][k]).filter(n=>n>0);
            if(!work.length)return;
            if(!p||!Number(p.dailyWage)){missing++;return;}
            pay+=Store.calcPayroll({dailyPays:work.map(n=>Math.round(n*p.dailyWage)),workDays:work.length}).netPay;
        });
        var rows=plan?plan.entries.filter(x=>x.amount<0).map(x=>({text:x.date+' '+x.label,amount:-x.amount})):[];
        var bills=Store.getBillings(),costs=Store.getCosts(),undated=0,scheduled=0;
        costs.forEach(c=>{
            if(c.approvalStatus!=='승인'||c.paymentStatus!=='미지급')return;
            if(!TradeBook.dateOK(c.dueDate)){undated++;return;}
            if(!plan&&c.dueDate.startsWith(month)){scheduled+=Number(c.amount)||0;rows.push({text:c.dueDate+' '+(c.name||'비용'),amount:Number(c.amount)||0});}
        });
        var excel=Ledger.data&&TradeBook.ledger===Ledger.data?Ledger.data.taxRows:null;
        var a=TradeBook.build(y,bills,costs,excel,TradeBook.confirmed).auto;
        function tax(i){
            var k=m+'_'+i,v=y===TradeBook.year?TaxPlan.values[k]:undefined;
            return v===undefined?a[k]:v;
        }
        var values=[plan?.start??null,plan?plan.income:null,plan?plan.out:scheduled,tax(3)??(pay||null),0,0,tax(6)];
        var gaps=[];
        [0,1,2,4,5].forEach(i=>{
            if(i===0&&m%3!==1&&tax(i)==null)return;
            if(tax(i)==null)gaps.push(TaxPlan.fields[i]);else values[i<3?4:5]+=tax(i);
        });
        return {rows:rows,values:values,gaps:gaps,missing:missing,undated:undated,plan:!!plan};
    },
    render:function(){
        if(!App.isAdminUser())return '';
        var month=this.month||(this.month=Store.getToday().slice(0,7)),r=this.compute(month);
        var changes=this.overrides[month]||(this.overrides[month]={});
        this.current=r;
        var html='<section class="bo-sheet"><div class="bo-row"><h2>월말 예상 잔액</h2><input type="month" aria-label="자금 기준월" value="'+month+'" onchange="if(this.value){OwnerCash.month=this.value;App.refreshPage()}"></div><output id="ownerBalance">'+this.summary()+'</output>'+
            (r.plan?'중앙 경리에 배정된 입금과 지출을 사용합니다. 앱 비용은 다시 더하지 않습니다.':'승인된 미지급 비용 중 지급 예정일이 이달인 건만 집계합니다. 지급일 미정 '+r.undated+'건 · 홀딩 제외. 월초 잔액과 입금액은 직접 입력하세요.')+
            '<details><summary>계산 내역과 중복 항목 조정</summary><p>급여는 해당 월 공수로 계산한 실수령액입니다. 세금과 보험료는 세금 화면에 입력한 금액을 사용합니다. 이미 지출 계획에 포함된 항목은 아래에서 제외하세요. 직접 입력하면 해당 항목의 합계를 대체합니다. 새로고침하면 보정값이 사라집니다.</p><div class="bo-row">';
        this.labels.forEach((label,i)=>{
            html+='<label>'+label+' (원)<input type="number" step="1" placeholder="'+(r.values[i]==null?'미확정':r.values[i].toLocaleString())+'" value="'+(changes[i]??'')+'" oninput="OwnerCash.edit(this,'+i+')"></label>';
        });
        html+='</div><p>별도로 계산한 급여·세금·보험료와 겹치는 지출은 체크하세요. 미지급금 수동 입력 시에는 입력액만 사용합니다.</p>';
        r.rows.forEach((row,i)=>{
            var key=JSON.stringify(row);
            html+='<label style="display:block"><input type="checkbox" '+(changes.skip?.has(key+i)?'checked':'')+' onchange="OwnerCash.skip(this,'+i+')"> 제외 · '+Store.escapeHtml(row.text)+' '+row.amount.toLocaleString()+'원</label>';
        });
        return html+'<a href="#cash">중앙 경리</a> · <a href="#tax">세금과 보험료</a></details></section>';
    },
    skip:function(el,i){
        var o=this.overrides[this.month],key=JSON.stringify(this.current.rows[i])+i;
        if(!o.skip)o.skip=new Set();
        if(el.checked)o.skip.add(key);else o.skip.delete(key);
        document.getElementById('ownerBalance').textContent=this.summary();
    },
    edit:function(el,i){
        var o=this.overrides[this.month];
        if(!el.value&&!el.validity.badInput)delete o[i];
        else o[i]=Number.isSafeInteger(el.valueAsNumber)?el.valueAsNumber:null;
        document.getElementById('ownerBalance').textContent=this.summary();
    },
    summary:function(){
        var r=this.current,o=this.overrides[this.month],missing=[],sum=0;
        r.values.forEach((v,i)=>{
            if(o[i]!==undefined)v=o[i];else if(i===2&&o.skip)r.rows.forEach((row,j)=>{if(o.skip.has(JSON.stringify(row)+j))v-=row.amount;});
            if(v==null)missing.push(this.labels[i]);else sum+=i<2?v:-v;
        });
        if(o[3]===undefined&&r.missing)missing.push('단가 누락 '+r.missing+'명');
        r.gaps.forEach(f=>{if(o[TaxPlan.fields.indexOf(f)<3?4:5]===undefined)missing.push(f);});
        if((o[0]===undefined?r.values[0]:o[0])==null)return '월초 잔액을 입력하세요 · 확인된 거래 순증감 '+sum.toLocaleString('ko-KR')+'원 · 미확정 '+missing.join(', ');
        return (missing.length?'입력분 기준 잠정 잔액 ':'예상 잔액 ')+sum.toLocaleString('ko-KR')+'원'+(missing.length?' · 미확정 '+missing.join(', '):'')+' · 중복 지출 확인 필요';
    }
};