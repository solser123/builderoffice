// 가상 자료만 사용하는 중앙 경리 시안. 운영 Store, Sync와 분리한다.
var CashDemo = {
    month: 0, site: '', delay: false, opening: 3500, extra: [],
    sites: ['본사','송도 상가','수원 물류센터','용인 주택'],
    // 일자, 현장, 내역, 만원(입금 양수), 상태
    months: [
        [[2,0,'사무실 임차료',-250,'지급완료'],[5,1,'기성 2회',1800,'입금완료'],[8,2,'철근 대금',-1350,'지급완료'],[10,0,'보험료',-400,'지급완료'],[17,1,'목공 노무비',-1700,'지급예정'],[18,2,'장비 임차료',-950,'지급예정'],[20,3,'레미콘',-1200,'지급예정'],[22,2,'기성 3회',4200,'입금예정'],[23,3,'전기 공사',-620,'승인대기'],[24,1,'추가 자재',-380,'보류'],[25,0,'급여',-1350,'지급예정'],[28,3,'기성 1회',1400,'입금예정'],[30,2,'운반비',-300,'지급예정']],
        [[2,0,'사무실 임차료',-250,'지급예정'],[5,3,'기성 2회',2300,'입금예정'],[10,0,'보험료',-400,'지급예정'],[12,2,'철근 대금',-1100,'지급예정'],[15,1,'외주 공사',-1600,'지급예정'],[19,1,'기성 3회',3100,'입금예정'],[20,3,'장비 임차료',-850,'승인대기'],[25,0,'급여',-1350,'지급예정'],[27,2,'운반비',-250,'보류']]
    ],
    rows: function(m) {
        return this.months[m].concat(this.extra.filter(x=>x.month===m).map(x=>x.row)).sort((a,b)=>a[0]-b[0]);
    },
    calc: function(m, opening) {
        var balance=opening, low=opening, day=0, incoming=0, outgoing=0;
        var rows=this.rows(m).map(r=>{
            var included=['보류','승인대기'].indexOf(r[4])<0 && !(this.delay && r[4]==='입금예정');
            if(included) {
                balance+=r[3];
                if(r[3]>0) incoming+=r[3]; else outgoing-=r[3];
                if(balance<low){low=balance;day=r[0];}
            }
            return {r,included,balance};
        });
        return {rows,balance,low,day,incoming,outgoing};
    },
    refresh: function() {
        document.getElementById('cashDemo').innerHTML=this.body();
    },
    add: function(form) {
        var data=new FormData(form);
        this.extra.push({month:this.month,row:[+data.get('day'),+data.get('site'),'추가 지급 시뮬레이션',-Number(data.get('amount')),'지급예정']});
        this.site='';this.refresh();
    },
    render: function() {
        return Ledger.render()+'<details><summary>가상 데이터로 연습하기</summary><section id="cashDemo">'+this.body()+'</section></details>';
    },
    body: function() {
        var m=this.month, start=m?this.calc(0,this.opening).balance:this.opening;
        var c=this.calc(m,start), fmt=n=>n.toLocaleString('ko-KR');
        var sum=(rows,status)=>rows.reduce((s,x)=>s+(x.r[4]===status?Math.abs(x.r[3]):0),0);
        var total=status=>fmt(sum(c.rows,status));
        var opts=this.sites.map((s,i)=>'<option value="'+i+'">'+s+'</option>').join('');
        var visible=c.rows.filter(x=>this.site===''||x.r[1]===Number(this.site));
        return `
<style>
#cashDemo{color:#19324a;font:14px/1.55 "Malgun Gothic",sans-serif;max-width:1240px;margin:auto;background:#f3f6fa;padding:16px;border-radius:16px}
#cashDemo *{box-sizing:border-box}
#cashDemo header,#cashDemo .line{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}
#cashDemo header{background:#122f49;color:white;padding:20px;border-radius:12px}
#cashDemo strong{font-size:21px}#cashDemo small{display:block;font-size:12px;color:#566b7c}
#cashDemo header small{color:#9ee9dc}#cashDemo .tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(155px,1fr));gap:10px}
#cashDemo article,#cashDemo .panel{background:white;border:1px solid #dce4ec;border-radius:12px;margin-top:12px;padding:15px;overflow:auto}
#cashDemo b{display:block;font-size:24px;letter-spacing:-.6px}
#cashDemo .neg{color:#b43b25}#cashDemo .pos{color:#007465}
#cashDemo .notice{padding:12px 15px;background:#dcf6ee;border-radius:10px;margin-top:12px}
#cashDemo .risk{background:#fff0de;color:#903c10}
#cashDemo table{width:100%;border-collapse:collapse;white-space:nowrap;font-size:13px;margin-top:10px}
#cashDemo td,#cashDemo th{text-align:right;padding:9px;border-bottom:1px solid #e8eef3}
#cashDemo th{background:#f2f6fa;color:#465970}
#cashDemo td:first-child,#cashDemo th:first-child{text-align:left}
#cashDemo select,#cashDemo input,#cashDemo button{padding:7px;border:1px solid #ccd9e4;border-radius:7px;background:white;color:#19324a;font:inherit}
#cashDemo input[type=number]{width:95px}#cashDemo button{background:#076e62;color:white;cursor:pointer;border:0;padding:8px 14px}
#cashDemo h3{margin:0;font-size:16px}#cashDemo label{white-space:nowrap}
#cashDemo .bar{height:6px;background:#dce9ee;border-radius:4px;overflow:hidden;margin-top:4px}
#cashDemo .bar i{background:#149889;height:100%;display:block}
</style>
<header><div><small>빌더오피스　/　중앙 경리　·　가상 데이터</small><strong>월간 자금 계획</strong></div>
<select aria-label="조회 월" onchange="CashDemo.month=+this.value;CashDemo.refresh()"><option value="0">2026년 12월</option><option value="1" ${m?'selected':''}>2027년 1월</option></select></header>
<div class="panel line"><label>12월 기초 잔액 <input type="number" min="0" max="99999999" step="1" value="${this.opening}" onchange="if(this.value && this.validity.valid){CashDemo.opening=+this.value}CashDemo.refresh()"> 만원</label>
<label><input type="checkbox" ${this.delay?'checked':''} onchange="CashDemo.delay=this.checked;CashDemo.refresh()"> 두 달간 예정 입금 제외</label>
<button onclick="CashDemo.extra=[];CashDemo.opening=3500;CashDemo.delay=false;CashDemo.site='';CashDemo.refresh()">시뮬레이션 초기화</button></div>
<div class="tiles">
<article>월초 잔액<b>${fmt(start)}</b><small>${m?'12월 말 예상액 이월':'직접 조정 가능'} · 만원</small></article>
<article>월 입금 합계<b class="pos">${fmt(c.incoming)}</b><small>입금 완료 ${total('입금완료')} · 예정 ${this.delay?'제외':total('입금예정')}</small></article>
<article>월 지출 합계<b>${fmt(c.outgoing)}</b><small>지급 완료 ${total('지급완료')} · 예정 ${total('지급예정')}</small></article>
<article>월말 예상 잔액<b class="${c.balance<0?'neg':'pos'}">${fmt(c.balance)}</b><small>승인 대기·보류 제외</small></article></div>
<div class="notice ${c.low<0?'risk':''}">${c.low<0?'첫 부족 시점 '+(start<0?'월초':c.rows.find(x=>x.balance<0).r[0]+'일')+'　·　최대 부족액 '+fmt(-c.low)+'만원':'잔액 부족 없음'}　|　최저 잔액 ${fmt(c.low)}만원 (${c.day?c.day+'일':'월초'})</div>
<div class="panel"><div class="line"><h3>현장별 자금 집계</h3><small>단위 만원 · 막대는 전체 지급 예정액 중 비중</small></div>
<table><thead><tr><th>구분</th><th>입금 반영액</th><th>지급 완료</th><th>지급 예정</th><th>승인 대기</th><th>보류</th></tr></thead><tbody>
${this.sites.concat('전체').map((s,i)=>{
var a=c.rows.filter(x=>i===this.sites.length||x.r[1]===i),pay=sum(a,'지급예정');
return '<tr><td>'+s+'</td><td>'+fmt(sum(a,'입금완료')+(this.delay?0:sum(a,'입금예정')))+'</td><td>'+fmt(sum(a,'지급완료'))+'</td><td>'+fmt(pay)+'<div class="bar"><i style="width:'+100*pay/Math.max(1,sum(c.rows,'지급예정'))+'%"></i></div></td><td>'+fmt(sum(a,'승인대기'))+'</td><td>'+fmt(sum(a,'보류'))+'</td></tr>';
}).join('')}</tbody></table></div>
<form class="panel" onsubmit="CashDemo.add(this);return false"><div class="line"><h3>현장 지급 추가 실험</h3><select name="site" aria-label="지급 현장">${opts}</select><label><input name="day" type="number" min="1" max="31" required value="19"> 일</label><label><input type="number" name="amount" min="1" max="99999999" required value="500"> 만원</label><button>예상액에 추가</button></div><small>실제 지급과 저장은 이루어지지 않습니다. 새로고침하면 초기화됩니다.</small></form>
<div class="panel"><div class="line"><h3>날짜별 입출금 내역</h3><select aria-label="내역 현장 필터" onchange="CashDemo.site=this.value;CashDemo.refresh()"><option value="">전체 현장</option>${opts.replace('value="'+this.site+'"','selected value="'+this.site+'"')}</select></div>
<small>필터는 내역에만 적용됩니다. 잔액은 전사 기준이며 같은 날은 표 순서대로 계산합니다.</small>
<table><thead><tr><th>일자</th><th>현장</th><th>항목</th><th>상태</th><th>금액</th><th>전사 잔액</th></tr></thead><tbody>
${visible.map(({r,included,balance})=>`<tr><td>${r[0]}일</td><td>${this.sites[r[1]]}</td><td>${r[2]}</td><td>${r[4]}</td><td class="${r[3]>0?'pos':''}">${fmt(r[3])}</td><td class="${included&&balance<0?'neg':''}">${included?fmt(balance):'제외'}</td></tr>`).join('')}
</tbody></table></div>`;
    }
};
