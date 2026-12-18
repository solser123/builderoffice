// 원본 금액은 부가세 포함 총액으로 유지한다. 증빙 정보는 거래에 함께 저장한다.
var TradeBook = {
    year:Math.max(2026,new Date().getFullYear()), ledger:null, confirmed:false,
    reset:function(){this.ledger=null;this.confirmed=false;this.year=Math.max(2026,new Date().getFullYear());},
    form:function(x,sale){
        var opts=[['','미확인'],['tax',sale?'과세 매출':'과세 매입 · 공제 확인'],['zero','세액 없음 (면세·영세 등)']];
        if(!sale)opts.push(['blocked','불공제 · 총액을 비용에 포함']);
        return '<div class="form-row"><div class="form-group"><label>부가세 구분</label><select class="form-control" id="tradeMode" onchange="TradeBook.toggle()">'+
            opts.map(a=>'<option value="'+a[0]+'" '+(x.vatMode===a[0]?'selected':'')+'>'+a[1]+'</option>').join('')+
            '</select></div><div class="form-group"><label>증빙일 (비우면 '+(sale?'청구일':'비용일')+')</label><input class="form-control" type="date" id="tradeDay" value="'+(this.dateOK(x.taxDate)?x.taxDate:'')+'"></div></div>'+
            '<div class="form-group" id="tradeGroup" '+(x.vatMode==='tax'?'':'hidden')+'><label>증빙 세액 (원) · 금액은 세금 포함 총액으로 입력하세요</label><input class="form-control" type="number" id="tradeVat" placeholder="비우면 총액 ÷ 11로 추정" value="'+(Number.isSafeInteger(x.vatAmount)?x.vatAmount:'')+'"></div>';
    },
    toggle:function(){document.getElementById('tradeGroup').hidden=document.getElementById('tradeMode').value!=='tax';},
    read:function(x,amount){
        var mode=document.getElementById('tradeMode').value, s=document.getElementById('tradeVat').value.trim();
        if(mode==='tax'&&s&&(!Number.isSafeInteger(+s)||Math.abs(+s)>Math.abs(amount)||Math.sign(+s)!==Math.sign(amount))){
            App.showToast('세액은 총액과 부호가 같은 원 단위 금액으로 입력하세요.','error');return false;
        }
        x.vatMode=mode;x.vatAmount=mode==='tax'&&s?Number(s):null;
        x.taxDate=document.getElementById('tradeDay').value;
        return true;
    },
    dateOK:function(d){return typeof d==='string'&&/^\d{4}-\d\d-\d\d$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d;},
    build:function(year,bills,costs,excel,confirmed){
        var months={},invalid=0,pending=0,planned=0,self=this;
        for(var i=-2;i<=12;i++){
            var key=new Date(Date.UTC(year,i-1,1)).toISOString().slice(0,7);
            months[key]={key:key,sales:0,costs:0,output:0,input:0,net:0,count:0,review:0,approx:0,issues:[]};
        }
        function add(x,sale,file){
            var date=x.taxDate||(sale?x.billDate:x.date),amount=sale?x.billAmount:x.amount;
            if(!self.dateOK(date)){invalid++;return;}
            var m=months[date.slice(0,7)];if(!m)return;
            var mode=x.vatMode,vat=x.vatAmount;
            if(file){
                if(x.reason){m.review++;m.issues.push('대장 '+x.id+'행 · '+x.reason);return;}
                mode=vat===0?'zero':confirmed?'tax':'';
            }
            if(!Number.isSafeInteger(amount)){m.review++;m.issues.push('금액 오류');return;}
            m.count++;m[sale?'sales':'costs']+=amount;
            if(mode==='tax'&&vat==null&&!file){vat=Math.round(amount/11);m.approx++;}
            if(mode==='zero'||(!sale&&mode==='blocked'))vat=0;
            if(!['tax','zero','blocked'].includes(mode)||(sale&&mode==='blocked')||!Number.isSafeInteger(vat)||Math.abs(vat)>Math.abs(amount)||(vat&&Math.sign(vat)!==Math.sign(amount))){
                m.review++;m.issues.push(file?'대장 '+x.id+'행 · 매입세액 확인':(sale?'매출 ':'비용 ')+date+' '+(x.siteName||'')+' '+(x.name||x.round||'')+' · 세액 확인');return;
            }
            m[sale?'output':'input']+=vat;
            m.net+=(sale?1:-1)*(amount-vat);
        }
        bills.forEach(b=>{if(!b.billDate){planned++;return;}add(b,true,false);});
        if(excel)excel.forEach(x=>add(x,false,true));
        else costs.forEach(c=>{if(c.approvalStatus&&c.approvalStatus!=='승인'){if(c.approvalStatus==='대기')pending++;return;}add(c,false,false);});
        var quarters=[],rows=Object.values(months),auto={};
        for(var j=0;j<5;j++){
            var part=rows.slice(j*3,j*3+3);
            var sum=k=>part.reduce((a,m)=>a+m[k],0);
            var due=sum('output')-sum('input'),count=sum('count'),review=sum('review');
            var q={month:1+j*3,due:due,count:count,review:review,approx:sum('approx'),start:part[0].key,end:part[2].key};
            quarters.push(q);
            if(count&&!review&&!invalid&&q.month<=12)auto[q.month+'_0']=Math.max(0,due);
        }
        var current=rows.slice(3),total=k=>current.reduce((n,m)=>n+m[k],0);
        return {rows:current,quarters:quarters,auto:auto,invalid:invalid,pending:pending,planned:planned,
            sales:total('sales'),costs:total('costs'),net:total('count')&&!total('review')&&!invalid?total('net'):null,
            issues:rows.flatMap(m=>m.issues)};
    },
    source:function(yes){
        this.ledger=yes?Ledger.data:null;this.confirmed=false;App.refreshPage();
    },
    selectYear:function(y){this.year=Number(y);TaxPlan.values={};App.refreshPage();},
    render:function(){
        var data=typeof Ledger!=='undefined'?Ledger.data:null;
        if(!data||data!==this.ledger){this.ledger=null;this.confirmed=false;}
        var use=!!this.ledger,y=this.year;
        var book=this.build(y,Store.getBillings(),Store.getCosts(),use?data.taxRows:null,this.confirmed);
        TaxPlan.auto=book.auto;
        var money=v=>v.toLocaleString('ko-KR')+'원';
        var latest=Math.max(2027,new Date().getFullYear()+1);
        var years=Array.from({length:latest-2025},(_,i)=>2026+i);
        var html='<section class="bo-sheet"><h2>매입·매출 자동 집계</h2><div class="bo-row"><label>연도 변경 시 임시 입력 초기화<select onchange="TradeBook.selectYear(this.value)">'+years.map(v=>'<option '+(v===y?'selected':'')+'>'+v+'</option>').join('')+'</select></label>'+
            '<label>매입 기준<select onchange="TradeBook.source(this.value===\'file\')"><option>승인 비용</option><option value="file" '+(use?'selected':'')+(!data?.taxRows?' disabled':'')+'>중앙 경리 엑셀로 대체</option></select></label><a href="#billings">기성 매출</a><a href="#costs">비용 관리</a><a href="#cash">매입 대장 열기</a></div>'+
            (use?'<p>대장만 집계합니다. 대장에 없는 비용은 포함되지 않습니다. 증빙이 불분명하거나 불공제 거래가 있으면 체크하지 마세요.</p><label style="display:block"><input type="checkbox" '+(this.confirmed?'checked':'')+' onchange="TradeBook.confirmed=this.checked;App.refreshPage()"> 대장의 세액 있는 매입 전부가 공제 대상임을 확인했습니다.</label>':
            '청구한 기성과 승인 비용을 증빙일 기준으로 모읍니다. 증빙일이 없으면 청구일·비용일을 씁니다. 입금·지급 여부에 따라 중복 집계하지 않습니다.')+
            '<output>매출 총액 '+money(book.sales)+'　매입·비용 총액 '+money(book.costs)+'　거래 차액(세액 조정 후) '+(book.net===null?'미확정':money(book.net))+'</output>'+
            '<details><summary>월별 집계와 확인할 거래 '+book.issues.length+'건</summary><table><thead><tr><th>거래월</th><th>매출 총액</th><th>매입 총액</th><th>매출세액</th><th>공제 매입세액</th><th>검토</th></tr></thead><tbody>'+
            book.rows.map(m=>'<tr><td>'+m.key+'</td><td>'+[m.sales,m.costs,m.output,m.input].map(money).join('</td><td>')+'</td><td>'+m.review+'건</td></tr>').join('')+'</tbody></table>'+
            book.issues.map(t=>'<div>'+Store.escapeHtml(t)+'</div>').join('')+'</details>'+
            '<p>전체 원본 중 청구 전 '+book.planned+'건 · 승인 대기 '+book.pending+'건 · 날짜 오류 '+book.invalid+'건. 반려 건은 제외합니다. 미확인 거래는 원본에서 부가세 구분을 선택하세요.</p></section>'+
            '<section class="bo-sheet"><h3>부가세 예상과 납부 계획</h3>일반 법인 분기별 추정입니다. 예정고지·이월·세액공제 등은 직접 보정하세요. 음수는 환급 검토로 표시하며 지출에 더하지 않습니다.<table><thead><tr><th>거래 기간</th><th>납부월</th><th>예상액</th><th>총액 ÷ 11 추정</th></tr></thead><tbody>';
        book.quarters.forEach(q=>{
            var status=book.invalid?'날짜 확인':q.review?'검토 '+q.review+'건':!q.count?'자료 없음':(q.due<0?'환급 검토 ':'납부 ')+money(Math.abs(q.due));
            html+='<tr><td>'+q.start+' ~ '+q.end+'</td><td>'+(q.month===13?(y+1)+'년 1':q.month)+'월</td><td>'+status+'</td><td>'+q.approx+'건</td></tr>';
        });
        html+='</tbody></table>납부월에 자동 반영합니다. 직접 입력한 금액이 우선하며, 지우면 자동값으로 돌아옵니다.</section>';
        if(y===2026&&book.net!==null)html+='<section class="bo-sheet"><h3>법인세 참고 시나리오</h3>현재 거래 차액을 가상 과세표준으로 적용한 산출세액 <b>'+money(TaxPlan.tax(Math.max(0,book.net)))+'</b> · 누락 비용, 감가상각, 세무조정 및 공제에 따라 달라집니다. 실제 납부 계획에는 합산하지 않습니다.</section>';
        return html;
    }
};
