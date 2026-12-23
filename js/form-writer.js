var PFWriter = {
    render(){
        return '<h3>바로 작성</h3><div class="bo-row"><button class="btn btn-primary" onclick="PFWriter.open(true)">합의서 및 부제소확약서 작성 · Word</button><button class="btn btn-primary" onclick="PFWriter.open(false)">PF 제품 납품 송장 작성 · Excel</button></div><div id="pfWriter"></div>';
    },
    field(key,label,type='text',required=true){
        return '<label>'+label+(required?' *':'')+(type==='area'?'<textarea rows="3"':'<input type="'+type+'"')+
            ' name="'+key+'" '+(required?'required ':'')+(type==='number'?'min="0" max="999999999" step="0.001" ':'')+
            (type==='area'?' maxlength="1500"></textarea>':' maxlength="120">')+'</label>';
    },
    group(title,fields){
        return '<h4>'+title+'</h4><div class="pf-grid">'+fields.map(args=>this.field(...args)).join('')+'</div>';
    },
    open(word){
        const box=document.getElementById('pfWriter');
        if(box.firstChild&&!confirm('현재 입력한 내용을 지우고 새로 작성할까요?'))return;
        const group=this.group.bind(this);
        box.innerHTML='<form autocomplete="off"><h3>'+(word?'합의서 및 부제소확약서':'제품 납품 송장')+'</h3>'+
            '<p>* 필수 입력 · 다운로드 전 화면을 벗어나면 입력값이 사라집니다. 서버에 저장되지 않습니다.</p>'+
            group(word?'갑 · 사업주':'공급자',[
                ['day',word?'합의일':'납품일','date'],['company','상호'],['biz','사업자등록번호'],['boss','대표자'],['phone','연락처'],['address','사업장 주소'],
                ...(word?[]:[['sector','업태'],['industry','업종']])
            ])+(word?
            group('을 · 근로자',[['worker','성명'],['birth','생년월일','date'],['home','주소'],['mobile','연락처']])+
            group('합의금 산정',[['rate','일당 (원)','number'],['total','총공수','number'],['paid','선지급 공수','number'],['payday','지급일','date'],['bank','은행 및 계좌번호'],['holder','예금주']])+
            '<output></output><p>기존 사건의 문구는 제외했습니다. 당사자가 검토한 조항을 입력하고 서명 전 출력 내용을 확인하세요.</p>'+
            group('합의 내용',[['subject','사안명 · 현장명'],['facts','제1조 · 사안의 개요 및 사실 확인','area'],['terms','제3조 · 부제소 확약 범위와 조건','area'],['privacy','제4조 · 비밀 유지 및 합의서 보관','area']]):
            group('납품처',[['client','받는 업체'],['project','거래 건명'],['contact','담당자'],['tel','전화번호']])+
            '<h4>납품 품목 · 최대 16행</h4><div class="pf-items"></div><button type="button" class="btn btn-secondary">＋ 품목 추가</button><output></output>'+
            group('특이사항',[['note','첫째 줄','text',false],['extra','둘째 줄','text',false]]))+
            '<div class="bo-row"><button class="btn btn-primary">'+(word?'Word 합의서':'Excel 송장')+' 다운로드</button><button type="button" class="btn btn-secondary">작성 닫기</button></div><p role="status"></p></form>';
        const form=box.firstChild, el=k=>form.elements.namedItem(k), val=k=>el(k).value.trim();
        const date=new Date();
        el('day').value=new Date(+date-date.getTimezoneOffset()*60000).toISOString().slice(0,10);
        const rows=()=>Array.from(form.querySelectorAll('.pf-item'));
        const money=n=>n.toLocaleString('ko-KR')+'원';
        function calculate(){
            const output=form.querySelector('output');
            if(word){
                const sum=Math.round(+val('rate')*+val('total')),prev=Math.round(+val('rate')*+val('paid'));
                el('paid').setCustomValidity(+val('paid')>+val('total')?'선지급 공수가 총공수를 초과합니다.':'');
                el('total').setCustomValidity(Number.isSafeInteger(sum)?'':'계산 가능한 금액을 초과했습니다.');
                output.textContent='총 합의금 '+money(sum)+'　−　기지급 '+money(prev)+'　=　최종 지급 '+money(sum-prev);
                return {sum,prev};
            }
            const units=new Map();
            let weight=0;
            const items=rows().map(row=>{
                const a=Array.from(row.querySelectorAll('input'),i=>i.value.trim());
                units.set(a[2],(units.get(a[2])||0)+Number(a[3]));
                weight+=Number(a[4]);
                return a;
            });
            output.textContent=items.length+'개 품목　'+Array.from(units,([u,q])=>q.toLocaleString('ko-KR')+' '+u).join(' · ')+'　총 중량 '+weight.toLocaleString('ko-KR')+' kg';
            return items;
        }
        if(word){
            el('rate').step=1;
            el('rate').min=1;
            el('total').min=0.001;
            el('paid').value=0;
        }else{
            let id=0;
            const add=form.querySelector('button');
            add.onclick=()=>{
                const row=document.createElement('div');
                row.className='pf-item';
                row.innerHTML=['품명','세부 사양','단위','수량','중량 (kg)','비고'].map((l,i)=>this.field('item'+id+'_'+i,l,i===3||i===4?'number':'text',![1,4,5].includes(i))).join('')+'<button type="button" class="btn btn-secondary">삭제</button>';
                id++;
                row.querySelectorAll('input')[3].min=0.001;
                row.lastChild.onclick=()=>{if(rows().length>1){row.remove();add.disabled=false;calculate()}else alert('품목은 한 줄 이상 필요합니다.')};
                form.querySelector('.pf-items').append(row);
                add.disabled=rows().length>=16;
                calculate();
            };
            add.click();
        }
        form.querySelector('.bo-row button:last-child').onclick=()=>{if(confirm('입력 내용을 지우고 닫을까요?'))box.replaceChildren()};
        form.oninput=calculate;
        calculate();
        form.onsubmit=e=>{
            e.preventDefault();
            const status=form.querySelector('[role=status]');
            for(const input of form.querySelectorAll('[required]')){
                if(!input.value.trim()){status.textContent='필수 항목에 공백만 입력할 수 없습니다.';input.focus();return}
            }
            const data=calculate();
            if(!form.reportValidity())return;
            try{
                const map=word?this.agreement(val,data,money):this.invoice(val,data);
                const url=URL.createObjectURL(new Blob([this.build(word,map)],{type:'application/vnd.openxmlformats-officedocument.'+(word?'wordprocessingml.document':'spreadsheetml.sheet')}));
                const a=document.createElement('a');
                a.href=url;
                a.download=(word?'합의서_및_부제소확약서_':'PF_납품송장_')+val('day')+(word?'.docx':'.xlsx');
                a.click();
                setTimeout(()=>URL.revokeObjectURL(url),60000);
                status.textContent='다운로드를 요청했습니다. 인쇄 전 줄바꿈과 서명란을 확인하세요.';
            }catch(err){status.textContent='문서를 만들지 못했습니다. 입력 내용을 복사해 보관한 뒤 다시 시도하세요.'}
        };
        box.scrollIntoView({block:'start'});
    },
    invoice(v,items){
        const cells={B6:v('client')+' 貴中',B7:'거래건명 : '+v('project'),B8:'담당자 : '+v('contact'),B9:'전화번호 : '+v('tel'),
            B12:Date.parse(v('day')+'T00:00:00Z')/86400000+25569,G6:v('biz'),G7:v('company'),G8:v('address'),
            G9:v('sector'),G10:v('industry'),G11:v('phone'),G12:v('boss'),B34:v('note'),B35:v('extra')};
        items.forEach((row,i)=>row.forEach((value,j)=>{cells['BCFGHI'[j]+(16+i)]=value}));
        return cells;
    },
    agreement(v,{sum,prev},money){
        const date=k=>v(k).replace('-', '년 ').replace('-', '월 ')+'일';
        const calc=q=>'일당 '+money(+v('rate'))+' × '+q+'공수';
        return {
            1:v('subject'),4:'상호: '+v('company'),6:v('biz'),8:'주소: '+v('address'),10:v('boss')+' / '+v('phone'),
            12:'성명: '+v('worker'),14:date('birth'),16:'주소: '+v('home'),18:v('mobile'),
            19:'갑과 을은 다음과 같이 합의한다.',21:v('facts'),25:'합의금의 산정 및 지급 내역은 다음과 같다.',
            29:'총 합의금',30:calc(v('total')),31:money(sum),32:'기지급액 차감',33:calc(v('paid')),34:'− '+money(prev),
            35:'금회 최종 지급액',36:'잔여 '+((+v('total')-+v('paid')).toFixed(3)*1)+'공수',37:money(sum-prev),
            39:v('bank')+'\n예금주: '+v('holder'),40:date('payday'),41:'제3조 (부제소 확약)',42:v('terms'),46:v('privacy'),48:date('day'),
            51:'상호 : '+v('company')+'\n사업자번호 : '+v('biz')+'\n주소 : '+v('address')+'\n대표자 : '+v('boss')+'   (서명 또는 인)',
            52:'성명 : '+v('worker')+'   (서명 또는 인)\n생년월일 : '+date('birth')+'\n주소 : '+v('home')+'\n연락처 : '+v('mobile')
        };
    },
    build(word,map){
        const zip=fflate.unzipSync(Uint8Array.from(atob(word?PFTemplates.word:PFTemplates.sheet),c=>c.charCodeAt(0)));
        const path=word?'word/document.xml':'xl/worksheets/sheet1.xml';
        const xml=fflate.strFromU8(zip[path]).replace(/@@([A-Z0-9]+)@@/g,(_,key)=>String(map[key]??'')
            .replace(/[\x00-\x08\x0b-\x1f\ufffe\uffff]/g,'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
            .replace(/\r?\n/g,word?'</w:t><w:br/><w:t xml:space="preserve">':' '));
        zip[path]=fflate.strToU8(word?xml:xml.replaceAll('<v></v>',''));
        return fflate.zipSync(zip);
    }
};
