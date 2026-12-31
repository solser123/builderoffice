var OwnerCash={
    month:'', overrides:{},
    reset:function(){ExpenseSheet.expanded=false;this.month='';this.overrides={};},
    labels:['월초 잔액','입금 예정','미지급금·기타 지출','실지급 급여','세금','보험료','퇴직급여 등'],
    compute:function(month){
        var y=+month.slice(0,4),m=+month.slice(5),plan=Ledger.data?Funds.calculate(month):null;
        var unitsByPerson=Store.getMonthlyTonghabGongsu(y,m),siteNames=new Map(Store.getSites().map(s=>[s.id,s.name]));
        var payroll=[],review=[],taxes=[];
        var people=new Map(Store.getPersonnel().map(p=>[p.id,p]));
        var days=Store.getMonthlyTonghabDaily(y,m),pay=0,missing=0;
        Object.keys(days).forEach(function(id){
            var p=people.get(id),work=Object.keys(days[id]).filter(k=>Number(k)>=1&&Number(k)<=31).map(k=>days[id][k]).filter(n=>n>0);
            if(!work.length)return;
            if(!p||!Number(p.dailyWage)){missing++;payroll.push({name:p?.name||'미등록',note:'단가 확인',amount:null});return;}
            var ins=Store.calcPayroll({dailyPays:work.map(n=>Math.round(n*p.dailyWage)),workDays:work.length});pay+=ins.netPay;var allocation=unitsByPerson[id]||{};
            var parts=Object.keys(allocation).filter(s=>s!=='grandTotal'&&allocation[s]>0).map(s=>({site:siteNames.get(s)||'미배정',units:Number(allocation[s])}));
            payroll.push({parts:parts,name:p.name,ins:ins,amount:ins.netPay,note:work.reduce((a,b)=>a+b,0)+'공 × '+Number(p.dailyWage).toLocaleString()+'원 − 공제 '+ins.totalDeduction.toLocaleString()+'원'});
        });
        var rows=plan?plan.entries.filter(x=>x.amount<0).map(x=>({date:x.date,key:x.key,site:x.site,label:x.label,vendor:'지급 계획',text:x.date+' '+x.label,amount:-x.amount})):[];
        var bills=Store.getBillings(),costs=Store.getCosts(),undated=0,scheduled=0;
        if(plan){
            var source=new Map(costs.map(c=>['cost-'+c.id,c]));
            rows.forEach(x=>{var cost=source.get(x.key);if(cost){x.kind=cost.expenseClass;x.vendor=cost.vendor;x.label=cost.name||x.label;}});
        }
        costs.forEach(c=>{
            if(c.approvalStatus!=='승인'||c.paymentStatus==='지급완료')return;
            var dateOK=TradeBook.dateOK(c.dueDate);
            var reason=c.paymentStatus==='홀딩'?'홀딩':!dateOK?'지급일 미정':c.dueDate.slice(0,7)<month?'이전 월 미지급':'';
            if(reason&&!(reason==='지급일 미정'&&!plan&&c.paymentStatus==='미지급'&&c.date?.startsWith(month)&&typeof PurchaseFlow!=='undefined')&&(!dateOK||c.dueDate.slice(0,7)<=month))review.push([(c.dueDate||'')+' '+(c.vendor||'')+' '+(c.name||''),c.siteName,Number(c.amount)||0,reason]);
            if(c.paymentStatus!=='미지급')return;
            if(!TradeBook.dateOK(c.dueDate)){undated++;return;}
            if(!plan&&c.dueDate.startsWith(month)){scheduled+=Number(c.amount)||0;rows.push({date:c.dueDate,vendor:c.vendor,kind:c.expenseClass,site:c.siteName||'본사',label:c.name,text:c.dueDate+' '+(c.name||'비용'),amount:Number(c.amount)||0});}
        });
        var excel=Ledger.data&&TradeBook.ledger===Ledger.data?Ledger.data.taxRows:null;
        var a=TradeBook.build(y,bills,costs,excel,TradeBook.confirmed).auto;
        function tax(i){
            var k=m+'_'+i,v=y===TradeBook.year?TaxPlan.values[k]:undefined;
            return v===undefined?a[k]:v;
        }
        const register=typeof PaymentRegister==='undefined'?[]:PaymentRegister.month(month);
        for(const original of register){
            const item={...original,amount:PaymentRegister.left(original)};
            if(item.status==='지급 완료')continue;
            const title=item.kind+' · '+item.name;
            if(!['미지급','일부 지급'].includes(item.status)||plan){
                review.push([title,'미배정',item.amount,plan?'지급 계획 대조':'지급 확인 대기']);continue;
            }
            if(item.kind==='급여'){
                if(tax(3)!=null||payroll.some(p=>p.name===item.name)){
                    review.push([title,'미배정',item.amount,'급여 중복 확인']);continue;
                }
                payroll.push({name:item.name,amount:item.amount,note:'지출대장 미지급',parts:[]});
                pay+=item.amount;continue;
            }
            rows.push({date:item.date,vendor:item.name,kind:item.kind,site:'미배정',label:item.kind==='대출'?'대출 원리금 미분리':title,text:title,amount:item.amount});
            scheduled+=item.amount;
        }
        const estimates=!plan&&typeof PurchaseFlow!=='undefined'?PurchaseFlow.cash(month):[];
        for(const line of estimates){rows.push(line);scheduled+=line.amount}
        var values=[plan?.start??null,plan?plan.income:null,plan?plan.out:scheduled,tax(3)??(pay||null),0,0,tax(6)];
        var gaps=[];
        [0,1,2,4,5].forEach(i=>{
            if(i===0&&m%3!==1&&tax(i)==null)return;
            taxes.push({i:i<3?4:5,name:TaxPlan.fields[i],note:tax(i)==null?"납부액 확인 필요":i===0&&y===TradeBook.year&&TaxPlan.values[m+"_0"]===undefined?"거래 기준 추정":"세금과 보험료 입력표",amount:tax(i)});
            if(tax(i)==null)gaps.push(TaxPlan.fields[i]);else values[i<3?4:5]+=tax(i);
        });
        return {review,estimates,manualPay:tax(3)!=null,payroll,taxes,rows:rows,values:values,gaps:gaps,missing:missing,undated:undated,plan:!!plan};
    },
    render:function(){
        if(!App.isAdminUser())return '';
        var month=this.month||(this.month=Store.getToday().slice(0,7)),r=this.compute(month);
        var changes=this.overrides[month]||(this.overrides[month]={});
        this.current=r;
        var html='<section class="bo-sheet"><div class="bo-row"><h2>월말 예상 잔액</h2><input type="month" aria-label="자금 기준월" value="'+month+'" onchange="if(this.value){OwnerCash.month=this.value;App.refreshPage()}"></div><output id="ownerBalance">'+this.summary()+'</output>'+
            (r.plan?'지급 계획에 배정된 입금과 지출을 사용합니다. 앱 비용은 다시 더하지 않습니다.':'지급월 기준 · 미확정 예상 '+r.estimates.length+'건 포함 · 홀딩 제외. 월초 잔액과 입금액은 직접 입력하세요.')+
            '<details><summary>계산 내역과 중복 항목 조정</summary><p>급여는 해당 월 공수로 계산한 실수령액입니다. 세금과 보험료는 세금 화면에 입력한 금액을 사용합니다. 이미 지출 계획에 포함된 항목은 아래에서 제외하세요. 직접 입력하면 해당 항목의 합계를 대체합니다. 새로고침하면 보정값이 사라집니다.</p><div class="bo-row">';
        this.labels.forEach((label,i)=>{
            html+='<label>'+label+' (원)<input type="number" step="1" placeholder="'+(r.values[i]==null?'미확정':r.values[i].toLocaleString())+'" value="'+(changes[i]??'')+'" oninput="OwnerCash.edit(this,'+i+')"></label>';
        });
        html+='</div><p>별도로 계산한 급여·세금·보험료와 겹치는 지출은 체크하세요. 미지급금 수동 입력 시에는 입력액만 사용합니다.</p>';
        r.rows.forEach((row,i)=>{
            var key=JSON.stringify(row);
            html+='<label style="display:block"><input type="checkbox" '+(changes.skip?.has(key+i)?'checked':'')+' onchange="OwnerCash.skip(this,'+i+')"> 제외 · '+Store.escapeHtml(row.text)+' '+row.amount.toLocaleString()+'원</label>';
        });
        return html+'<a href="#cash">지급 계획</a> · <a href="#tax">세금과 보험료</a></details></section>';
    },
    skip:function(el,i){
        var o=this.overrides[this.month],key=JSON.stringify(this.current.rows[i])+i;
        if(!o.skip)o.skip=new Set();
        if(el.checked)o.skip.add(key);else o.skip.delete(key);
        document.getElementById('ownerBalance').textContent=this.summary();ExpenseSheet.update();
    },
    edit:function(el,i){
        var o=this.overrides[this.month];
        if(!el.value&&!el.validity.badInput)delete o[i];
        else o[i]=Number.isSafeInteger(el.valueAsNumber)?el.valueAsNumber:null;
        document.getElementById('ownerBalance').textContent=this.summary();ExpenseSheet.update();
    },
    summary:function(){
        var r=this.current,o=this.overrides[this.month],missing=[],sum=0;
        r.values.forEach((v,i)=>{
            if(o[i]!==undefined)v=o[i];else if(i===2&&o.skip)r.rows.forEach((row,j)=>{if(o.skip.has(JSON.stringify(row)+j))v-=row.amount;});
            if(v==null)missing.push(this.labels[i]);else sum+=i<2?v:-v;
        });
        if(o[3]===undefined&&r.missing)missing.push('단가 누락 '+r.missing+'명');
        r.gaps.forEach(f=>{if(o[TaxPlan.fields.indexOf(f)<3?4:5]===undefined)missing.push(f);});
        if((o[0]===undefined?r.values[0]:o[0])==null)return '월초 잔액을 입력하세요 · 예상 순증감 '+sum.toLocaleString('ko-KR')+'원 · 미확정 '+missing.join(', ');
        return (missing.length?'입력분 기준 잠정 잔액 ':'예상 잔액 ')+sum.toLocaleString('ko-KR')+'원'+(missing.length?' · 미확정 '+missing.join(', '):'')+' · 중복 지출 확인 필요';
    }
};
var ExpenseSheet={
    expanded:false,
    classify:function(x){
        if(x.i!==2)return ['','','','급여','세금','보험료','퇴직급여'][x.i];
        if(['은행 이자','대출 이자','대출 원금','세금','세무 수수료','보험료','일반 지출'].includes(x.kind))return x.kind;
        var label=String(x.note||'').replace(/\s/g,'');
        if(/원리금|원금.*이자|이자.*원금/.test(label))return '원리금 미분리';
        if(/원금상환|대출원금/.test(label))return '대출 원금';
        if(/이자/.test(label)&&/대출|차입|융자|마이너스통장/.test(label))return '대출 이자';
        if(/이자/.test(label))return '은행 이자';
        if(/기장료|세무수수료|세무대리/.test(label))return '세무 수수료';
        if(/부가세|부가가치세|원천세|소득세|법인세|지방세|재산세|취득세/.test(label))return '세금';
        if(/보험료/.test(label))return '보험료';
        return '일반 지출';
    },
    breakdown:function(lines){
        var bySite=new Map(),byKind=new Map(),finance=[],all=[];
        function record(x,site,amount){
            site=String(site||'미배정').trim()||'미배정';
            if(/^(본사|사무실|본사 사무실|본사비용)$/.test(site))site='본사';
            if(site==='현장 미배정')site='미배정';
            var kind=ExpenseSheet.classify(x),row={...x,site,kind,amount};
            if(!bySite.has(site))bySite.set(site,[]);
            bySite.get(site).push(row);all.push(row);
            if(['일반 지출','급여','퇴직급여'].includes(kind))return;
            finance.push(row);
            if(!byKind.has(kind))byKind.set(kind,[]);
            byKind.get(kind).push(row);
        }
        lines.forEach(x=>{
            if(x.parts?.length&&x.amount!=null){
                var total=x.parts.reduce((a,p)=>a+p.units,0),used=0,units=0;
                x.parts.forEach(p=>{
                    units+=p.units;
                    var cumulative=Math.round(x.amount*units/total);
                    record(x,p.site,cumulative-used);used=cumulative;
                });
            }else record(x,x.site==='전 현장'?'미배정':x.site||([4,5,6].includes(x.i)?'본사':'미배정'),x.amount);
        });
        return {bySite,byKind,finance,all};
    },
    sections:function(d,table){
        var b=this.breakdown(d.lines),money=this.money,esc=Store.escapeHtml;
        function subtotal(rows){
            var missing=rows.filter(x=>x.amount==null).length;
            var sum=rows.reduce((n,x)=>n+(x.amount||0),0);
            return (missing===rows.length&&missing?'미확정':money(sum)+(missing?' + 미확정 '+missing+'건':''));
        }
        var sites=Array.from(b.bySite.keys()).filter(k=>k!=='본사'&&k!=='미배정').sort();
        var main=b.bySite.get('본사')||[],other=b.bySite.get('미배정')||[];
        var html='<h3>현장별 지출과 본사 운영비</h3><p>아래 표는 위 지출을 다시 분류한 내역입니다. 급여는 현장별 공수 비율로 나누며, 회사 단위 세금·보험료·퇴직급여는 본사에 표시합니다.</p>';
        html+=table(['구분','지출 건수','일반 지출','급여·퇴직','세금·보험·금융','지출 소계'],[...sites,'본사',...(other.length?['미배정']:[])].map(site=>{
            var rows=b.bySite.get(site)||[];
            return [site,String(rows.length),subtotal(rows.filter(x=>x.kind==='일반 지출')),subtotal(rows.filter(x=>x.i===3||x.i===6)),subtotal(rows.filter(x=>b.finance.includes(x))),subtotal(rows)];
        }));
        html+='<output>현장 합계 '+subtotal(sites.flatMap(s=>b.bySite.get(s)))+'　·　본사 '+subtotal(main)+(other.length?'　·　미배정 '+subtotal(other):'')+'</output>';
        function detail(rows){return table(['예정일','현장','항목','거래처·은행','내역','금액'],rows.map(x=>[x.date||'미정',x.site,x.kind,x.who,x.note,money(x.amount)]));}
        html+='<h3>세무·보험 및 금융비용</h3>';
        var keys=['세금','세무 수수료','보험료','은행 이자','대출 이자','대출 원금','원리금 미분리'];
        html+=table(['항목','세부 항목 수','지출액'],keys.filter(k=>k!=='원리금 미분리'||b.byKind.has(k)).map(k=>{
            var rows=b.byKind.get(k)||[];return [k,String(rows.length),rows.length?subtotal(rows):'등록 내역 없음'];
        }));
        var interest=b.finance.filter(x=>['은행 이자','대출 이자'].includes(x.kind));
        html+='<output>등록된 이자 합계 '+subtotal(interest)+' · 원금 및 미분리 원리금 제외</output>';
        var banks=new Map();
        b.finance.filter(x=>['은행 이자','대출 이자','대출 원금','원리금 미분리'].includes(x.kind)).forEach(x=>{
            var bank=x.who&&x.who!=='지급 계획'?x.who:'은행명 미입력';
            if(!banks.has(bank))banks.set(bank,[]);
            banks.get(bank).push(x);
        });
        if(banks.size)html+=table(['은행·거래처','은행 이자','대출 이자','이자 합계','대출 원금','미분리 원리금'],Array.from(banks,([name,rows])=>{
            function group(k){return subtotal(rows.filter(x=>x.kind===k));}
            return [name,group('은행 이자'),group('대출 이자'),subtotal(rows.filter(x=>interest.includes(x))),group('대출 원금'),group('원리금 미분리')];
        }));
        html+=detail(b.finance);
        html+='<p>비용 관리에서 은행명은 거래처에, 대출명은 항목명에 입력하세요. 자동 분류는 항목명 기준입니다. 세금 입력표와 중복되는 비용은 계산 내역에서 제외하세요.</p>';
        b.bySite.forEach((rows,site)=>{html+='<details class="site-expense"><summary>'+esc(site)+' 세부 지출 · '+subtotal(rows)+'</summary>'+detail(rows)+'</details>';});
        return html;
    },
    data:function(){
        var r=OwnerCash.current,o=OwnerCash.overrides[OwnerCash.month],lines=[],excluded=r.review.slice();
        function add(i,date,who,site,note,amount,kind,parts){
            lines.push({kind,parts,i,date,who,site,note,amount});
        }
        r.rows.forEach((x,j)=>{
            if(o[2]!==undefined||o.skip?.has(JSON.stringify(x)+j))excluded.push([x.text,x.site,x.amount,o[2]!==undefined?'합계 직접 입력':'중복 제외']);
            else add(2,x.date,x.vendor,x.site,x.label,x.amount,x.kind);
        });
        if(o[3]===undefined&&!r.manualPay){
            r.payroll.forEach(p=>add(3,'',p.name,'전 현장',p.note,p.amount,null,p.parts));
            if(!r.payroll.length)add(3,'','급여','', '공수 또는 실지급액 입력 필요',null);
        }
        r.taxes.forEach(x=>{if(o[x.i]===undefined)add(x.i,'',x.name,'',x.note,x.amount);});
        for(var i=2;i<7;i++){
            if(o[i]!==undefined)add(i,'',OwnerCash.labels[i],'','합계 직접 입력 · 세부 항목 대체',o[i]);
            else if(i===6||i===3&&r.manualPay)add(i,'',OwnerCash.labels[i],'','세금과 보험료 입력표',r.values[i]);
        }
        lines.sort((a,b)=>(a.date||'9999').localeCompare(b.date||'9999')||a.i-b.i);
        return {lines,excluded,total:lines.reduce((n,l)=>n+(l.amount||0),0),missing:lines.filter(l=>l.amount==null).length};
    },
    money:function(n){return n==null?'미확정':n.toLocaleString('ko-KR')+'원';},
    card:function(){
        var d=this.data();
        return '<button type="button" id="expensesButton" class="cf-card cf-clickable" aria-controls="expensesReport" aria-expanded="'+this.expanded+'" onclick="ExpenseSheet.toggle()"><span class="cf-label">📤 나갈 돈 예상 · '+OwnerCash.month+'</span><strong class="cf-value">'+this.money(d.total)+'</strong><span class="cf-sub">'+(d.missing?'미확정 '+d.missing+'건 · ':'')+'지출명세서 '+(this.expanded?'닫기 ↑':'보기 →')+'</span></button>';
    },
    toggle:function(){
        if(!App.isAdminUser())return;
        this.expanded=!this.expanded;if(Receipts.expanded){Receipts.expanded=false;App.refreshPage();}else this.update();
        document.getElementById(this.expanded?'expensesReport':'expensesButton').focus();
    },
    update:function(){
        var btn=document.getElementById('expensesButton');
        if(!btn||!App.isAdminUser())return;
        btn.outerHTML=this.card();
        document.getElementById('expensesReport').outerHTML=this.render();
    },
    render:function(){
        if(!this.expanded||!App.isAdminUser())return '<div id="expensesReport" hidden></div>';
        var d=this.data(),money=this.money,esc=s=>Store.escapeHtml(String(s||'—'));
        function table(head,rows){
            return '<div class="expense-scroll"><table><thead><tr>'+head.map(t=>'<th>'+t+'</th>').join('')+'</tr></thead><tbody>'+rows.map(row=>'<tr>'+row.map(v=>'<td>'+esc(v)+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
        }
        var html='<section class="bo-sheet" id="expensesReport" tabindex="-1"><div class="bo-row"><h2>'+OwnerCash.month.replace('-','년 ')+'월 지출 예정 명세서</h2><button class="btn btn-secondary" onclick="window.print()">인쇄 / PDF</button><button class="btn btn-secondary" onclick="ExpenseSheet.toggle()">닫기</button></div>'+
            '<output>지출 예정 합계 '+money(d.total)+' · 미확정 '+d.missing+'건 제외</output><p>지급일 순으로 표시합니다. 날짜가 없는 급여·세금·보험료는 선택한 달의 예상액입니다.</p>'+
            table(['지급 예정일','구분','지급처·대상','현장','내역 및 산출 근거','지출액'],d.lines.map(x=>[x.date||'일자 미정',OwnerCash.labels[x.i],x.who,x.site,x.note,money(x.amount)]));
        html+=this.sections(d,table);
        var pay=OwnerCash.current.payroll.filter(p=>p.ins);
        if(pay.length){
            html+='<h3>급여 공제 내역 · 공수 기준 참고용</h3><p>지급총액에서 공제한 내역입니다. 지출 합계에 다시 더하지 않습니다.</p>'+
            table(['직원','총급여','소득세','지방세','국민연금','건강','장기요양','고용','실지급액'],pay.map(p=>[p.name,...['grossPay','incomeTax','residentTax','pension','health','longCare','employment','netPay'].map(k=>money(p.ins[k]))]));
        }
        if(d.excluded.length)html+='<h3>합계 제외 · 지급 여부 확인</h3>'+table(['일자·항목','현장','금액','사유'],d.excluded.map(x=>[x[0],x[1],money(x[2]),x[3]]));
        return html+'<output>'+esc(OwnerCash.summary())+'</output><small>내부 자금 계획용 · 실제 지급을 증명하는 영수증이 아닙니다.</small></section>';
    }
};
if(typeof window!=='undefined'){
    window.addEventListener('beforeprint',function(){
        var report=document.querySelector('#expensesReport:not([hidden]),#receiptsReport:not([hidden])');
        if(!report||!App.isAdminUser())return;
        document.getElementById('expensePrint')?.remove();
        var copy=report.cloneNode(true);copy.id='expensePrint';copy.querySelectorAll("details").forEach(el=>el.open=true);document.body.appendChild(copy);
    });
    window.addEventListener('afterprint',function(){document.getElementById('expensePrint')?.remove();});
}
