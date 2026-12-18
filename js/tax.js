var TaxPlan = {
    fields:['부가세','원천세·지방세','법인세(국세)','실지급 급여','고용·산재','건강·연금·장기요양','퇴직급여 등'],
    values:{},auto:{},
    reset:function(){this.values={};this.auto={};if(typeof TradeBook!=='undefined')TradeBook.reset();},
    tax:function(n){
        var rate=n<=2e8?10:n<=2e10?20:n<=3e11?22:25;
        var deduction={10:0,20:20000000,22:420000000,25:9420000000};
        return Math.floor(n*rate/100)-deduction[rate];
    },
    total:function(keys){
        var n=0, missing=0;
        keys.forEach(k=>{var v=TaxPlan.values[k]===undefined?TaxPlan.auto[k]:TaxPlan.values[k];if(v==null)missing++;else n+=v;});
        return n.toLocaleString('ko-KR')+'원'+(missing?' (잠정, '+missing+'칸 미입력)':'');
    },
    input:function(k,label){
        return '<input style="width:138px" aria-label="'+label+'" inputmode="numeric" placeholder="'+(this.auto[k]!=null?'자동 '+this.auto[k].toLocaleString():'미확정')+'" value="'+(this.values[k]??'')+'" oninput="TaxPlan.edit(this,\''+k+'\')">';
    },
    edit:function(el,k){
        var s=el.value.trim();
        var ok=/^(\d+|\d{1,3}(,\d{3})+)$/.test(s)&&Number(s.replace(/,/g,''))<1e13;
        el.style.borderColor=ok||!s?'':'red';
        if(!s)delete this.values[k];else this.values[k]=ok?Number(s.replace(/,/g,'')):null;
        document.querySelectorAll('[data-sum]').forEach(e=>e.textContent=this.total(e.dataset.sum.split(' ')));
        var box=document.getElementById('corpResult');if(box)box.textContent=this.result();
    },
    result:function(){
        var v=this.values;
        if([v.base,v.credit,v.paid].some(x=>x==null))return '추가 납부액 미확정 · 세 항목을 모두 입력하세요.';
        var tax=this.tax(v.base),due=tax-v.credit-v.paid;
        if(v.credit>tax)return '공제·감면 적용 한도를 확인하세요.';
        return '산출세액 '+tax.toLocaleString()+'원 / '+(due<0?'초과 납부 검토액 ':'추가 납부 예상액 ')+Math.abs(due).toLocaleString()+'원';
    },
    render:function(){
        var labels=['1월 부가세 확정 · 3월 전년도 법인세 및 건설업 자진신고 대상 고용·산재 정산','4월 부가세 예정 및 전년도 법인지방소득세','7월 부가세 확정 · 8월 법인세 중간예납 대상 확인','10월 부가세 예정 · 12월 결산 추정'];
        function sum(keys){return '<span data-sum="'+keys.join(' ')+'">'+TaxPlan.total(keys)+'</span>';}
        var linked=typeof TradeBook!=='undefined',year=linked?TradeBook.year:2026;
        var html=(linked?TradeBook.render():'')+'<section class="bo-sheet"><h2>'+year+'년 분기별 지출 계획</h2>12월 결산 일반법인 기준 · 고지서와 급여대장에서 실제 나갈 금액을 원 단위로 입력하세요. 해당 없으면 0을 입력하세요. 빨간 칸은 합계에서 제외합니다.<br>급여는 공제 후 금액, 보험료는 근로자 부담분을 포함한 납부 총액입니다. 원천세는 일반적으로 다음 달 10일까지이며 반기납부와 기한 연장은 따로 확인하세요.<br><b>수동 보정값은 새로고침·로그아웃 시 사라집니다. 자동 금액은 거래에서 다시 계산합니다.</b></section>';
        labels.forEach(function(label,q){
            var keys=[],rows='';
            TaxPlan.fields.forEach(function(f,i){
                rows+='<tr><th>'+f+'</th>';
                for(var m=q*3+1;m<=q*3+3;m++){
                    var k=m+'_'+i;keys.push(k);
                    rows+='<td>'+TaxPlan.input(k,m+'월 '+f)+'</td>';
                }
                rows+='</tr>';
            });
            html+='<section class="bo-sheet"><h3>'+(q+1)+'분기 · '+label+'</h3><output>'+sum(keys)+'</output><details><summary>월별 금액 입력</summary><table><thead><tr><th>납부 항목</th>'+[1,2,3].map(n=>'<th>'+(3*q+n)+'월</th>').join('')+'</tr></thead><tbody>'+rows+'<tr><th>월 지출</th>'+[0,1,2].map(n=>'<td>'+sum(keys.filter((k,i)=>i%3===n))+'</td>').join('')+'</tr></tbody></table></details></section>';
        });
        if(year!==2026)return html+'<section class="bo-sheet">해당 연도 법인세율은 별도 확인이 필요합니다.</section>';
        return html+'<section class="bo-sheet"><h2>2026년 결산 · 다음 해 3월 법인세 예상</h2>일반 영리법인 국세 기준입니다. 세무조정 후 과세표준을 사용하세요. 특별세율, 최저한세, 가산세와 4월 법인지방소득세는 별도 검토합니다. 분기 지출에는 자동 합산되지 않습니다.<div class="bo-row">'+['예상 과세표준','적용 공제·감면액','중간예납 등 기납부액'].map((s,i)=>'<label>'+s+this.input(['base','credit','paid'][i],s)+'</label>').join('')+'</div><output id="corpResult">'+this.result()+'</output>관련 자료 · '+[
            ['국세청 법인세율','https://www.nts.go.kr/nts/cm/cntnts/cntntsView.do?cntntsId=7746&mi=2320'],
            ['부가세','https://www.nts.go.kr/nts/cm/cntnts/cntntsView.do?cntntsId=7761&mi=2401'],
            ['원천세','https://sc.nts.go.kr/nts/cm/cntnts/cntntsView.do?cntntsId=7702&mi=2290'],
            ['근로기준법','https://www.law.go.kr/법령/근로기준법'],
            ['고용·산재보험료징수법','https://www.law.go.kr/lsLinkCommonInfo.do?chrClsCd=010202&lsJoLnkSeq=1033155711'],
            ['퇴직급여법','https://www.law.go.kr/법령/근로자퇴직급여보장법']
        ].map(a=>'<a target="_blank" rel="noopener noreferrer" href="'+a[1]+'">'+a[0]+'</a>').join(' · ')+'</section>';
    }
};
