// 선택한 대장은 브라우저 메모리에서만 처리한다.
var Ledger = {
    data:null, plan:{}, month:'', filter:'open', period:'', site:'', query:'',
    clear:function(){
        if(typeof document!=='undefined') document.getElementById('ledger')?.replaceChildren();
        if(typeof TradeBook!=="undefined"){TradeBook.ledger=null;TradeBook.confirmed=false;}
        Funds.reset();this.data=null; this.plan={}; this.site=this.period=this.query=''; this.filter='open';
    },
    read:async function(file){
        if(file.size>20000000) throw Error('size');
        var bytes=new Uint8Array(await file.arrayBuffer()), view=new DataView(bytes.buffer);
        var u16=i=>view.getUint16(i,true), u32=i=>view.getUint32(i,true);
        var dec=new TextDecoder(), entries=new Map(), end=bytes.length-22;
        while(end>=0 && u32(end)!==0x06054b50) end--;
        if(end<0) throw Error('zip');
        for(var i=0,p=u32(end+16);i<u16(end+10);i++){
            if(u32(p)!==0x02014b50) throw Error('zip');
            var name=dec.decode(bytes.slice(p+46,p+46+u16(p+28)));
            entries.set(name,p);
            p+=46+u16(p+28)+u16(p+30)+u16(p+32);
        }
        async function xml(path){
            var pos=entries.get(path);
            if(pos==null || u32(pos+24)>30000000) throw Error('sheet');
            var at=u32(pos+42), from=at+30+u16(at+26)+u16(at+28);
            var raw=bytes.slice(from,from+u32(pos+20));
            if(u16(pos+10)===8){
                var stream=new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
                var reader=stream.getReader(),parts=[],size=0;
                while(true){
                    var part=await reader.read();
                    if(part.done) break;
                    size+=part.value.length;
                    if(size>30000000){await reader.cancel();throw Error('size');}
                    parts.push(part.value);
                }
                raw=await new Blob(parts).arrayBuffer();
            }
            var doc=new DOMParser().parseFromString(dec.decode(raw),'application/xml');
            if(doc.querySelector('parsererror')) throw Error('xml');
            return doc;
        }
        var wb=await xml('xl/workbook.xml'), links=await xml('xl/_rels/workbook.xml.rels');
        var strings=entries.has('xl/sharedStrings.xml')?Array.from((await xml('xl/sharedStrings.xml')).querySelectorAll('si'),v=>v.textContent):[];
        async function sheet(title){
            var id=Array.from(wb.querySelectorAll('sheet')).find(x=>x.getAttribute('name')===title).getAttribute('r:id');
            var path=Array.from(links.querySelectorAll('Relationship')).find(x=>x.getAttribute('Id')===id).getAttribute('Target');
            var doc=await xml(path.startsWith('/')?path.slice(1):'xl/'+path), rows={};
            doc.querySelectorAll('row').forEach(row=>{
                var r=rows[+row.getAttribute('r')]={};
                row.querySelectorAll('c').forEach(c=>{
                    var col=c.getAttribute('r').replace(/[0-9]/g,''), type=c.getAttribute('t');
                    var v=c.querySelector('v')?.textContent;
                    if(type==='inlineStr') r[col]=c.querySelector('is')?.textContent;
                    else if(v!=null && v!=='') r[col]=type==='s'?strings[+v]:(!type||type==='n')?Number(v):v;
                });
            });
            return rows;
        }
        return this.extract(await sheet('DB국세청매입 & 송금현황'),await sheet('월별 고정지출'));
    },
    extract:function(rows,fixed){
        if(rows[2].B!=='승인번호'||rows[2].O!=='합계금액'||rows[2].AO!=='잔액'||fixed[1].D!=='예상금액') throw Error('layout');
        var list=[],counts=new Map(), recurring=[],day=0;
        for(var r of Object.values(rows)) if(r.B) counts.set(r.B,(counts.get(r.B)||0)+1);
        for(var [key,r] of Object.entries(rows)){
            if(+key<3||!(r.A||r.B||r.O!=null||r.AJ!=null)) continue;
            var date=typeof r.A==='number'?new Date((r.A-25569)*86400000).toISOString().slice(0,10):String(r.A||'').slice(0,10);
            var paid=[r.AJ,r.AK,r.AL,r.AM,r.AN].filter(v=>v!=null);
            var amount=r.O, balance=r.AO;
            var reason=!r.B?'승인번호 없음':counts.get(r.B)>1?'승인번호 중복':!Number.isSafeInteger(amount)?'금액 확인':
                !paid.every(Number.isSafeInteger)?'송금 형식':!Number.isSafeInteger(balance)?'잔액 누락 또는 오류':
                amount-paid.reduce((a,b)=>a+b,0)!==balance?'잔액 불일치':'';
            list.push({id:+key,date:date,vendor:String(r.G||'미기재'),amount:amount,balance:balance,reason:reason,
                status:reason?'check':balance>0?'open':balance<0?'minus':'zero'});
        }
        for(var j=2;j<=25;j++){
            var row=fixed[j]||{};
            if(row.A) day=parseInt(row.A,10);
            if(!row.B&&!row.C) continue;
            var desc=String(row.C||'');
            recurring.push({id:j,day:day,name:[17,18,21,22].includes(j)?row.B:desc.split('/')[0].replace(/^\d+호\d+ /,'').slice(0,24),
                amount:Number.isSafeInteger(row.D)?row.D:null,quarter:/3달|분기/.test(desc)});
        }
        // 기존 자금계획의 JSON 서명은 바꾸지 않는다. 별도의 대조용 원본만 유지한다.
        var result={list,recurring};
        if(rows[2].P==='공급가액'&&rows[2].Q==='세액'){
            Object.defineProperty(result,'taxRows',{value:list.map(function(r){
                var raw=rows[r.id], ok=Number.isSafeInteger(raw.P)&&Number.isSafeInteger(raw.Q)&&raw.P+raw.Q===r.amount;
                return {id:r.id,date:r.date,amount:r.amount,vatAmount:raw.Q,
                    reason:r.reason||(!ok?'공급가액과 세액 확인':'')};
            })});
        }
        return result;
    },
    load:async function(input){
        var file=input.files[0]; if(!file)return;
        input.disabled=true;
        try{
            var data=await this.read(file);
            if(!input.isConnected || (typeof App!=='undefined' && !App.isAdminUser()))return;
            if(Funds.dirty&&!confirm('기존 계획을 닫고 새 대장을 여시겠습니까?'))return;
            this.clear();this.data=data;this.month=new Date().toLocaleDateString('sv-SE').slice(0,7);
            this.refresh();
        }catch(e){alert('대장을 읽지 못했습니다. 원본 양식의 xlsx 파일과 시트명을 확인해 주세요.');}
        finally{input.disabled=false;input.value='';}
    },
    refresh:function(){document.getElementById('ledger').innerHTML=this.body();},
    render:function(){return '<section id="ledger">'+this.body()+'</section>';},
    assign:function(id,field,value){
        var p=this.plan[id]||(this.plan[id]={});
        Funds.dirty=true;p[field]=value;
        var table=document.querySelector('#ledger .ledger-scroll');
        var top=table.scrollTop,left=table.scrollLeft;
        this.refresh();
        table=document.querySelector('#ledger .ledger-scroll');
        table.scrollTop=top;table.scrollLeft=left;
    },
    body:function(){
        var esc=v=>String(v).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
        var fmt=v=>Number.isSafeInteger(v)?v.toLocaleString('ko-KR'):'확인 필요';
        var head=`<style>
#ledger{font:14px/1.6 "Malgun Gothic",sans-serif;color:#18334c;background:#f0f5f8;padding:14px;border-radius:14px;max-width:1400px;margin:auto}
#ledger .box{background:white;border-radius:12px;padding:16px;margin:10px 0;overflow:auto}
#ledger .flex{display:flex;gap:12px;flex-wrap:wrap;align-items:center;justify-content:space-between}
#ledger .top{background:#12334c;color:white}
#ledger strong{font-size:20px;display:block}
#ledger input,#ledger select,#ledger button{font:inherit;border:1px solid #cad7e0;background:white;color:#15354c;padding:6px;border-radius:6px;max-width:100%}
#ledger button{cursor:pointer;color:white;background:#06796f}
#ledger table{width:100%;border-collapse:collapse;white-space:nowrap;font-size:13px}
#ledger th,#ledger td{text-align:right;padding:8px;border-bottom:1px solid #e0e9ef}
#ledger th{background:#eff5fa;position:sticky;top:0;z-index:1}
#ledger td:first-child,#ledger th:first-child{text-align:left}
#ledger .warn{background:#fff2d9;color:#80490c}
#ledger summary{cursor:pointer;font-weight:bold}
#ledger .cards>div{flex:1;min-width:180px}
</style><div class="box top flex"><div><strong>중앙 경리　/　미지급금 대장</strong>내 PC에서만 계산합니다. 새로고침하기 전에 계획 파일을 저장하세요.</div>
<label>대장 열기 <input type="file" accept=".xlsx" onchange="Ledger.load(this)"></label></div>`;
        if(!this.data)return head+'<div class="box">월별 고정지출과 국세청 매입 및 송금현황이 있는 엑셀 파일을 선택하세요. 아래 가상 자금 계획과 별도로 계산합니다.</div>';
        var rows=this.data.list, fixed=this.data.recurring, plan=this.plan, m=this.month;
        var group=k=>rows.filter(r=>r.status===k), open=group('open'), minus=group('minus');
        var sum=(arr,key)=>arr.reduce((s,r)=>s+(r[key]||0),0);
        var selected=open.filter(r=>plan[r.id]?.date?.slice(0,7)===m);
        var regular=fixed.filter(r=>!r.quarter&&r.amount!=null), variable=fixed.filter(r=>r.amount==null);
        var sites=new Map(),days=new Map();
        for(var r of selected){
            var s=plan[r.id].site||'현장 미배정',d=plan[r.id].date;
            sites.set(s,(sites.get(s)||0)+r.balance);
            days.set(d,(days.get(d)||0)+r.balance);
        }
        var lines=map=>Array.from(map).sort().map(([k,v])=>esc(k)+'　'+fmt(v)+'원').join('<br>')||'배정 내역 없음';
        var options=(pairs,val)=>pairs.map(([k,v])=>'<option value="'+esc(k)+'" '+(val===k?'selected':'')+'>'+esc(v)+'</option>').join('');
        var filter=(key,items)=>'<select aria-label="'+esc(items[0][1])+'" onchange="Ledger.'+key+'=this.value;Ledger.refresh()">'+options(items,this[key])+'</select>';
        var periods=[...new Set(rows.map(r=>r.date.slice(0,7)))].sort().reverse();
        var shown=rows.filter(r=>(!this.filter||r.status===this.filter)&&(!this.period||r.date.startsWith(this.period))&&r.vendor.includes(this.query)).reverse();
        return head+`<div class="flex cards">
<div class="box">양수 잔액 ${open.length}건<strong>${fmt(sum(open,'balance'))}원</strong>작성일 전체 기준</div>
<div class="box">음수 잔액 ${minus.length}건<strong>${fmt(sum(minus,'balance'))}원</strong>상계 전 확인 필요</div>
<div class="box">잔액 0원 ${group('zero').length}건<strong>별도 확인 ${group('check').length}건</strong>확인 대상은 합계 제외</div></div>
<div class="box"><div class="flex"><label>지급 계획월 <input type="month" value="${esc(m)}" onchange="if(this.value){Ledger.month=this.value;Ledger.refresh()}"></label>
<strong>배정한 매입 ${selected.length}건　${fmt(sum(selected,'balance'))}원</strong></div>
<div class="flex"><div>현장별<br>${lines(sites)}</div><div>지급일별<br>${lines(days)}</div></div></div>
${Funds.view(esc,fmt)}
<details class="box"><summary>월별 고정지출　일반 항목 기재액 ${fmt(sum(regular,'amount'))}원　/　금액 미입력 ${variable.length}건</summary>
분기 표시 항목 기재액 ${fmt(sum(fixed.filter(r=>r.quarter),'amount'))}원은 별도입니다. 출금일은 위 행을 이어받았습니다.
<table><tr><th>원본 행</th><th>출금일</th><th>내용</th><th>주기</th><th>예상금액(원)</th></tr>
${fixed.map(r=>`<tr><td>${r.id}</td><td>${r.day}일</td><td>${esc(r.name)}</td><td>${r.quarter?'분기':'일반'}</td><td>${fmt(r.amount)}</td></tr>`).join('')}</table></details>
<div class="box warn">매입 작성일과 지급 예정일은 다릅니다. 아래에서 지급일을 지정한 양수 잔액만 해당 월에 반영합니다. 고정지출과 중복되는지 확인한 뒤 배정하세요.</div>
<div class="box flex">${filter('filter',[['','전체 상태'],['open','양수 잔액'],['minus','음수 잔액'],['check','확인 필요'],['zero','잔액 0원']])}
${filter('period',[['','전체 작성월'],...periods.map(v=>[v,v])])}
<form onsubmit="Ledger.query=this.elements.vendor.value.trim();Ledger.refresh();return false"><input name="vendor" placeholder="거래처 검색" value="${esc(this.query)}"><button>검색</button></form>
${shown.length}건　양수 잔액 ${fmt(sum(shown.filter(r=>r.status==='open'),'balance'))}원</div>
<div class="box ledger-scroll" style="max-height:540px"><table><thead><tr><th>원본 행</th><th>작성일</th><th>거래처</th><th>합계금액(원)</th><th>잔액(원)</th><th>현장</th><th>지급 예정일</th></tr></thead><tbody>
${shown.map(r=>`<tr><td>${r.id}</td><td>${esc(r.date)}</td><td>${esc(r.vendor)}</td><td>${fmt(r.amount)}</td><td>${fmt(r.balance)}</td>${r.status==='open'?`<td><input list="fundSites" maxlength="500" aria-label="현장 ${r.id}" style="width:110px" placeholder="미배정" value="${esc(plan[r.id]?.site||'')}" onchange="Ledger.assign(${r.id},'site',this.value.trim())"></td><td><input aria-label="지급일 ${r.id}" type="date" value="${esc(plan[r.id]?.date||'')}" onchange="Ledger.assign(${r.id},'date',this.value)"></td>`:`<td colspan="2">${esc(r.reason|| (r.status==='minus'?'상계 확인':'잔액 없음'))}</td>`}</tr>`).join('')}
</tbody></table></div><button onclick="if(!Funds.dirty||confirm('변경 사항을 버리고 닫을까요?')){Ledger.clear();Ledger.refresh()}">대장 닫기</button>`;
    }
};
