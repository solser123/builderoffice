var Ops={
    state:null,selected:'',filter:'',month:'',busy:false,session:0,
    reset(){this.session++;this.billSource='';this.state=null;this.selected=this.filter=this.month='';this.busy=false;this.pending=null;this.user=null;this.rev=0},
    esc(v){return Store.escapeHtml(String(v??'')).replaceAll('"','&quot;').replaceAll("'","&#39;")},
    money(n){return n==null?'확인 필요':n.toLocaleString('ko-KR')+'원'},
    job(){return this.state.jobs.find(j=>j.id===this.selected)},
    demo(){return this.user?.companyId==='local'&&this.user.uid==='local_'+this.user.role},
    ref(){return FB.doc('operationBooks',this.user.companyId,'registers','main')},
    async load(){
        if(!App.isAdminUser()||this.busy)return;
        if(this.demo()&&this.user===App.currentUser&&this.state){this.paint();return}
        this.reset();this.user=App.currentUser;
        if(this.demo()){this.state=OperationBook.blank();this.paint();return}
        const token=this.session;
        this.busy=true;
        try{
            const ref=this.ref();const snap=await FB.transaction(tx=>tx.get(ref));
            if(token!==this.session||this.user!==App.currentUser)return;
            const data=snap.exists()?snap.data():null;
            this.state=data?JSON.parse(data.payload):OperationBook.blank();this.rev=data?.revision||0;
        }catch(e){App.showToast('관리대장을 열지 못했습니다. 회사 권한과 서버 연결을 확인하세요.','error')}
        finally{if(token===this.session){this.busy=false;this.paint()}}
    },
    async commit(action,fn){
        if(!this.state||this.busy||!App.isAdminUser()||this.user!==App.currentUser)return;
        const token=this.session,rev=this.rev,copy=structuredClone(this.state);
        this.busy=true;
        try{
            const id=fn(copy,copy.jobs.find(j=>j.id===this.selected));
            copy.history.push({at:new Date().toISOString(),who:this.user.name||this.user.id,action,id:id||this.selected});
            const payload=JSON.stringify(copy);
            if(new TextEncoder().encode(payload).length>740000)throw Error('저장 용량에 도달했습니다. 백업 후 관리자에게 문의하세요.');
            if(!this.demo()){
                const ref=this.ref();
                await FB.transaction(async tx=>{
                    const s=await tx.get(ref);
                    if(token!==this.session||this.user!==App.currentUser)throw Error('세션 변경');
                    if((s.exists()?s.data().revision:0)!==rev)throw Error('다른 관리자가 수정했습니다. 현재 입력을 복사하고 대장을 다시 열어주세요.');
                    tx.set(ref,{payload,revision:rev+1,updatedAt:FB.serverTimestamp(),editor:FB.getCurrentUser().uid});
                });
                if(token!==this.session)return;
            }
            this.state=copy;this.rev++;if(id){this.selected=id;this.filter=''}
            App.closeModal();this.paint();App.showToast(action+' 완료','success');
        }catch(e){if(token===this.session)alert(e.code?'서버 저장 실패 · 연결과 관리자 권한을 확인하세요.':e.message)}
        finally{if(token===this.session)this.busy=false}
    },
    paint(){if(TradeScan.panel?.isConnected)TradeScan.draw(TradeScan.panel);if(App.currentPage==='dashboard'){App.refreshPage();return}const el=document.getElementById('ops');if(el&&App.currentPage==='operations')el.outerHTML=this.render()},
    option(list,current=''){return list.map(([v,n])=>'<option value="'+this.esc(v)+'" '+(v===current?'selected':'')+'>'+this.esc(n)+'</option>').join('')},
    button(text,fn){return '<button class="btn btn-secondary" onclick="Ops.'+fn+'">'+text+'</button>'},
    render(){
        if(this.user&&this.user!==App.currentUser)this.reset();
        const b=this.button,E=this.esc,M=this.money,B=OperationBook,S=this.state;
        let html='<section class="bo-sheet" id="ops"><div class="bo-row"><h2>공사 · 제작납품 관리대장</h2>'+b(S?'다시 열기':'회사 대장 열기','load()')+'</div>';
        if(!S)return html+'<p>대표·관리자 전용입니다. 회사 대장에서 거래처와 주문을 연결하세요.</p></section>';
        if(this.demo())html+='<output>체험 계정 · 관리대장은 이 탭의 메모리에서만 작동합니다. 회사 서버에는 저장되지 않습니다.</output>';
        const clients=S.clients.map(c=>[c.id,c.name]),bills=Store.getBillings(),today=Store.getToday();
        this.month=this.month||today.slice(0,7);
        const jobs=S.jobs.filter(j=>!this.filter||this.filter===j.client);
        if(!jobs.some(j=>j.id===this.selected))this.selected=jobs[0]?.id||'';
        const job=this.job(),locked=S.locks.includes(this.month);
        html+='<div class="bo-row">'+b('＋ 거래처·별칭','client()')+b('＋ 공사·주문 품목','edit(false)')+
            '<select aria-label="거래처" onchange="Ops.filter=this.value;Ops.paint()">'+this.option([['','전체 거래처'],...clients],this.filter)+'</select>'+
            '<input type="month" aria-label="관리 월" value="'+this.month+'" onchange="Ops.month=this.value;Ops.paint()">'+b(locked?'대장 마감 해제':'대장 월 마감','lock()')+b('엑셀 내보내기','exportJobs()')+b('백업','backup()')+b('검토함 '+(S.queue?.length||0)+'건','reopen()')+b('기존 현장번호 연결','migrate()')+'</div>';
        const unassigned=Store.getAllSiteFinance().total.unassigned;
        if(unassigned)html+='<p>전체 기간 현장 미연결 비용 '+M(unassigned)+' · 현장명과 번호를 대조하세요.</p>';
        const linked=bills.filter(x=>x.billDate?.startsWith(this.month)&&jobs.some(j=>j.id===x.jobId));
        const events=jobs.flatMap(j=>B.active(j)).filter(e=>e.date.startsWith(this.month));
        const total=(list,k)=>M(list.reduce((s,x)=>s+Number(x[k]),0));
        html+='<output>'+this.month+'　연결 청구 '+total(linked,'billAmount')+'　배분 원가 '+total(events.filter(e=>e.category),'amount')+'　연결 명세서 '+total(events.filter(e=>e.kind==='명세서'),'amount')+'</output>'+
            '<small>청구일·원가 발생일·문서일 기준입니다. 명세서는 청구액에 합산하지 않습니다. 아래 수량과 손익은 주문 누계입니다.</small>';
        const missing=Store.getCosts().filter(c=>c.date?.startsWith(this.month)&&c.approvalStatus==='승인'&&!S.jobs.some(j=>B.active(j).some(e=>e.costId===c.id)));
        html+='<details><summary>기존 장부 대조 · 미연결 승인 비용 '+missing.length+'건 / 미연결 기성 '+bills.filter(x=>x.billDate?.startsWith(this.month)&&!x.jobId).length+'건 (회사 전체)</summary>'+
            missing.map(c=>E(c.date+' '+(c.siteName||'본사')+' '+c.name)+' '+M(+c.amount)).join('<br>')+'<p>기존 비용과 기성은 자동 이관하지 않습니다. 주문별 원가 배분 또는 기성 수정에서 연결하세요.</p></details>';
        html+='<div class="ops-scroll"><table><thead><tr><th>업체 / 주문번호</th><th>품목 · 공사</th><th>단계 / 납기</th><th>미출하</th><th>검수 대기</th><th>미청구 수량</th><th>미수금</th><th>주의</th></tr></thead><tbody>';
        jobs.forEach((j,i)=>{
            const t=B.totals(j,bills),c=S.clients.find(x=>x.id===j.client);
            const stage=!t.left?'출하 완료':t.shipped?'부분 출하':j.outDay?'도금 완료':j.inDay?'도금 중':j.made?'제작 완료':'진행 중';
            const warn=[t.left&&j.due&&j.due<today?'납기 지연':'',t.issues?'안전 미조치':'',t.margin<0?'손실 예상':'',t.unbilled<0?'청구 초과':''].filter(Boolean).join(' · ');
            html+='<tr class="'+(job===j?'ops-focus':'')+'"><td>'+b(E(c.name+' / '+j.number+'-'+j.line),'choose('+i+')')+'</td><td>'+E(j.title)+'</td><td>'+stage+' '+E(j.due)+'</td><td>'+t.left+E(j.unit)+'</td><td>'+t.waiting+'</td><td>'+t.unbilled+'</td><td>'+M(t.receivable)+'</td><td>'+warn+'</td></tr>';
        });
        html+='</tbody></table></div>';
        html+=OperationsAudit.render(S,Store);
        if(job)html+=this.detail(job);
        return html+'<details><summary>변경 이력 · '+this.rev+'회</summary>'+S.history.slice(-50).reverse().map(x=>E(new Date(x.at).toLocaleString('ko-KR')+' '+x.who+' '+x.action+' '+(S.jobs.find(j=>j.id===x.id)?.number||''))).join('<br>')+'</details></section>';
    },
    choose(i){this.selected=this.state.jobs.filter(j=>!this.filter||j.client===this.filter)[i].id;this.paint()},
    detail(j){
        const B=OperationBook,t=B.totals(j,Store.getBillings()),E=this.esc,M=this.money,b=this.button;
        const site=Store.getSites().find(s=>s.id===j.site);
        const g=j.site?Object.values(Store.getMonthlySiteGongsu(...this.month.split('-').map(Number),j.site)).reduce((s,x)=>s+x.total,0):0;
        let h='<h3>'+E(j.title)+'　'+E(j.qty+j.unit)+' · '+E(site?.name||'현장 미연결')+'</h3><p>'+E([j.contact,j.drawing,j.plater,j.note].filter(Boolean).join(' · '))+'</p>'+
            '<div class="bo-row">'+b('기본정보·예산','edit(true)')+b('출하·검수·반품','movement()')+b('원가 배분','cost()')+b('공수 배분','allocate(true)')+b('물량 대조','materials()')+b('자재 출고 배분','allocate(false)')+b('작업일보','work()')+b('장비 안전점검','safety()')+b('PF 송장 작성','invoice()')+b('기성청구 작성','bill()')+'</div>'+
            '<output>누적 원가 '+M(t.actual)+'　완료 예상원가 '+M(t.estimate)+'　예상이익 '+M(t.margin)+'　기청구 '+M(t.billed)+'</output>'+
            '<div class="pf-grid">'+B.categories.map((k,i)=>'<div>'+k+' '+M(t.costs[i])+' / 예산 '+M((j["budget"+i]??"")===""?null:+j["budget"+i])+((j["budget"+i]??"")!==""&&t.costs[i]>+j["budget"+i]?' ⚠ 초과':'')+'</div>').join('')+'</div>'+
            '<p>해당 월 현장 전체 '+g+'공수 · 작업일보는 대조용이며 급여에 재합산되지 않습니다. 승인 비용과 직접 투입 원가의 중복을 확인하세요.</p>';
        h+='<div class="ops-scroll"><table><tbody>';
        j.events.forEach((e,i)=>{
            h+='<tr><td>'+E(e.date)+'</td><td>'+E(e.kind)+'</td><td>'+E(e.desc)+'</td><td>'+E(e.amount?M(e.amount):e.qty?e.qty+j.unit:e.result||'')+'</td><td>'+
                (e.voided?'취소 · '+E(e.voided): (e.kind==='명세서'?(Store.getBillings().some(x=>x.sourceEvent===e.id)?'기성 연결됨':b('청구 초안','bill('+i+')')):'')+
                (e.result==='불량'?(e.fixed?E(e.fixed):b('조치 기록','fix('+i+')')):'')+(['출하','반품'].includes(e.kind)?b(Number.isSafeInteger(e.deliveryValue)?'금액 '+M(e.deliveryValue):'납품액 입력','adjustDelivery('+i+')'):'')+
                (e.category?b('비목 변경','retag('+i+')'):'')+b('기록 취소','voidEvent('+i+')'))+'</td></tr>';
        });
        return h+'</tbody></table></div><div id="pfWriter"></div>';
    },
    form(title,fields,save,initial={}){
        const E=this.esc;
        let body=fields.map(([key,label,type='text',optional=false])=>{
            const v=initial[key]??(key==='date'||key==='start'?Store.getToday():'');
            const attrs=' name="'+key+'" '+(optional?'':'required ');
            return '<label>'+label+(optional?'':' *')+(Array.isArray(type)?'<select '+attrs+'>'+this.option(type,v)+'</select>':
                '<input '+attrs+' type="'+type+'" value="'+E(v)+'" maxlength="160" '+(type==='number'?'min="0" max="999999999999" step="'+(['qty','day','night','units','baseline','takeoff','received'].includes(key)?'0.001':'1')+'"':'')+'>')+'</label>';
        }).join('');
        App.showModal('<div class="modal-header"><h3>'+E(title)+'</h3><button class="modal-close" onclick="App.closeModal()">×</button></div><form id="opsForm" class="bo-sheet"><div class="pf-grid">'+body+'</div><button class="btn btn-primary">검토 후 저장</button></form>');
        const f=document.getElementById('opsForm'),id=this.selected,token=this.session;
        f.onsubmit=e=>{
            e.preventDefault();
            if(this.session!==token||id!==this.selected)return alert('화면이 변경되었습니다. 다시 열어주세요.');
            const x=Object.fromEntries(new FormData(f));
            for(const el of f.querySelectorAll('input')){
                x[el.name]=el.value.trim();
                if(el.required&&!x[el.name])return alert('필수 값을 확인하세요.');
                if(el.type==='number'&&x[el.name]!=='')x[el.name]=Number(x[el.name]);
            }
            save(x);
        };
    },
    async keep(){
        const rows=TradeScan.panel?.rowsData.filter(r=>!r.jobs&&r.amount>0&&r.date)||[];
        if(!rows.length)return alert('날짜와 금액이 있는 문서가 없습니다.');
        if(!this.state||this.user!==App.currentUser)await this.load();
        if(!this.state)return;
        const unique=new Set(rows.map(r=>r.type+OperationBook.fingerprint(this.state,r)));
        if(!confirm('중복 제외 최대 '+unique.size+'건의 파일명·쪽수·거래처·건명·일자·구분·금액·부가세 표시를 회사 검토함에 저장할까요? 원본은 제외합니다.'))return;
        this.commit('검토함 저장',s=>{
            s.queue=s.queue||[];
            const key=r=>r.type+OperationBook.fingerprint(s,r);
            const seen=new Set(s.queue.map(key));
            let added=0;
            for(const r of rows){
                if(seen.has(key(r)))continue;
                seen.add(key(r));added++;
                const {kind,amount,date,vendor,name,type,vat,page,file}=r;
                s.queue.push({kind,amount,date,vendor,name,type,vat,page,file});
            }
            if(!added)throw Error('이미 보관된 문서입니다.');
        });
    },
    reopen(){
        const box=TradeScan.panel,rows=this.state.queue||[];
        if(!box||!rows.length)return alert('보관한 검토 자료가 없습니다.');
        const key=r=>r.type+OperationBook.fingerprint(this.state,r);
        const seen=new Set(box.rowsData.map(key));
        box.rowsData.push(...structuredClone(rows.filter(r=>!seen.has(key(r)))));
        TradeScan.draw(box);
        box.querySelector('#tradeStatus').textContent='회사 검토함 · 원본 확인이 필요하면 파일을 다시 끌어 놓으세요.';
        box.scrollIntoView();
    },
    materials(){
        this.form('계약·산출·입고 물량 비교',[['date','확인일','date'],['desc','품명·규격·구분'],['unit','단위'],['baseline','계약 수량','number'],['takeoff','최종 산출 수량','number'],['received','입고 누계','number']],x=>{
            const n=Math.round((x.takeoff-x.received)*1000)/1000;
            this.record({...x,kind:'물량 대조',desc:x.desc+' · 계약 '+x.baseline+' / 산출 '+x.takeoff+' / 입고 '+x.received+' / '+(n<0?'초과 ':'부족 ')+Math.abs(n)+x.unit});
        });
    },
    productionRows(rows){
        const fields=['접수일자','고객사','담당자','도면번호및도면명','제작품명','수량','공장제작완료일','도금집','도금집입고일','도금완료(출고)일','현장납품일','현재진행상태','비고(특이사항)'];
        const norm=v=>String(v??'').replace(/\s/g,'');
        const start=rows.findIndex(r=>['고객사','제작품명','수량','접수일자'].every(x=>r.some(v=>norm(v)===x)));
        if(start<0)return null;
        const indexes=fields.map(k=>rows[start].findIndex(v=>norm(v)===k));
        const date=v=>{
            if(v instanceof Date)return [v.getFullYear(),v.getMonth()+1,v.getDate()].map(n=>String(n).padStart(2,'0')).join('-');
            const m=norm(v).match(/^(20\d\d)[.년/-](\d{1,2})[.월/-](\d{1,2})[일.]?$/);
            return m?m[1]+'-'+m[2].padStart(2,'0')+'-'+m[3].padStart(2,'0'):'';
        };
        return rows.slice(start+1).map((r,i)=>{
            const [day,vendor,contact,drawing,title,q,made,plater,inDay,outDay,delivery,status,note]=indexes.map(n=>r[n]??'');
            const qty=Number(norm(q).replaceAll(',',''));
            if(!vendor&&!title&&!drawing&&!qty)return null;
            return {row:start+i+2,vendor:String(vendor),contact:String(contact),drawing:String(drawing),title:String(title),
                start:date(day),qty:qty>0?qty:'',made:date(made),plater:String(plater),inDay:date(inDay),outDay:date(outDay),
                note:[status,date(delivery)&&'기존 납품일 '+date(delivery),note].filter(Boolean).join(' · ').slice(0,160)};
        }).filter(Boolean);
    },
    async importJob(row){
        if(!this.state||this.user!==App.currentUser)await this.load();
        if(!this.state)return;
        const client=OperationBook.client(this.state,row.vendor);
        if(!client&&row.vendor){
            this.client(row.vendor);return;
        }
        this.edit(false,{...row,client:client?.id||'',line:'1',unit:'',number:''});
    },
    exportJobs(){
        const rows=[['접수 일자','고객사','담당자','도면 번호 및 도면명','제작품명','수량','공장 제작 완료일','도금집','도금집 입고일','도금 완료(출고)일','현장 납품일','현재 진행 상태','비고 (특이사항)','수주번호','순번','단위','검수량','미출하','검수 대기','미청구 수량','배분원가','예상이익','미수금']];
        for(const j of this.state.jobs.filter(j=>!this.filter||j.client===this.filter)){
            const t=OperationBook.totals(j,Store.getBillings()),client=this.state.clients.find(c=>c.id===j.client);
            const shipped=OperationBook.active(j).filter(e=>e.kind==='출하').map(e=>e.date).sort().at(-1);
            rows.push([j.start,client?.name,j.contact,j.drawing,j.title,j.qty,j.made,j.plater,j.inDay,j.outDay,shipped||'',t.left?(t.shipped?'부분 출하':'진행 중'):'출하 완료',j.note,j.number,j.line,j.unit,t.accepted,t.left,t.waiting,t.unbilled,t.actual,t.margin,t.receivable]);
        }
        this.writeExcel(rows);
    },
    async writeExcel(rows){
        if(!window.XLSX)await TimeSheet.script('xlsx.full.min.js');
        const book=XLSX.utils.book_new(),sheet=XLSX.utils.aoa_to_sheet(rows);
        sheet['!cols']=rows[0].map((v,i)=>({wch:[3,4,12].includes(i)?36:18}));
        XLSX.utils.book_append_sheet(book,sheet,'제작 납품 관리대장');
        XLSX.writeFile(book,'제작_납품_관리대장_'+Store.getToday()+'.xlsx');
    },
    client(name=""){
        this.form('거래처 등록',[['name','거래처명'],['aliases','별칭 · 쉼표 구분','text',true]],x=>this.commit('거래처 등록',s=>{
            OperationBook.addClient(s,{id:crypto.randomUUID(),name:x.name,aliases:x.aliases.split(',').map(v=>v.trim()).filter(Boolean)});
        }),{name});
    },
    edit(editing,preset){
        const s=this.state,j=editing?this.job():null;
        if(!s.clients.length)return this.client();
        const fields=[['client','거래처',[['','거래처 선택'],...s.clients.map(c=>[c.id,c.name])]],['type','업무',['제작','공사','설치지원'].map(n=>[n,n])],
            ['number','수주·공사 번호'],['line','품목 순번'],['site','현장',[['','미연결'],...Store.getSites().map(v=>[v.id,v.name])],true],
            ['contract','기성 계약',[['','미연결'],...Store.getContracts().filter(c=>c.status!=='해지').map(c=>[c.id,c.siteName+' · '+c.title])],true],
            ['title','제작품명 / 공사명'],['contact','담당자','text',true],['drawing','도면 번호·명칭·버전','text',true],
            ['qty','수주 수량','number'],['unit','단위'],['start','접수일','date'],['due','납기','date',true],
            ['made','공장 제작 완료일','date',true],['plater','도금업체','text',true],['inDay','도금 입고일','date',true],['outDay','도금 출고일','date',true],
            ['sales','승인 공급가액','number',true],['openPO','미이행 발주액','number',true],['remaining','미발주 잔여 예상비','number',true],
            ...OperationBook.categories.map((k,i)=>['budget'+i,k+' 실행예산','number',true]),['note','특이사항','text',true]];
        this.form('공사·주문 품목 / 원 단위',fields,x=>this.commit('주문 저장',(book,old)=>{
            if(j&&OperationBook.locked(book,j.start))throw Error('접수 월 마감 상태입니다.');
            const next={...x,id:j?.id||crypto.randomUUID(),events:j?old.events:[]};
            const bills=Store.getBillings();
            if(OperationBook.locked(book,x.start)&&!j)throw Error('마감 월에 신규 접수할 수 없습니다.');
            if(j&&(j.events.length||bills.some(b=>b.jobId===j.id))&&['client','site','unit','contract','number','line','start'].some(k=>j[k]!==x[k]&&(k!=='contract'||j.contract)))throw Error('이력 있는 품목의 거래처·현장·단위·번호·기존 계약은 변경할 수 없습니다.');
            const site=Store.getSites().find(v=>v.id===x.site),ct=Store.getContracts().find(v=>v.id===x.contract);
            if(site&&ct&&(ct.siteId?ct.siteId!==site.id:site.name!==ct.siteName))throw Error('계약과 현장이 다릅니다.');
            OperationBook.validate(book,next,bills);
            if(j)Object.assign(old,next);else book.jobs.unshift(next);
            return next.id;
        }),j||preset||{client:this.filter,line:'1',qty:1,unit:'EA'});
    },
    record(e){
        this.commit(e.kind,(s,j)=>OperationBook.add(s,j,{...e,id:crypto.randomUUID()},Store.getBillings()));
    },
    movement(){
        this.form('출하와 검수',[['date','일자','date'],['kind','구분',['출하','검수','검수취소','반품'].map(n=>[n,n])],['qty','수량','number'],['deliveryValue','출하·반품 공급가액 (총액, 비우면 수량 비례 추정)','number',true],['desc','송장·인수증 번호 또는 사유']],x=>{
            if(!['출하','반품'].includes(x.kind))delete x.deliveryValue;
            this.record(x);
        });
        const f=document.getElementById('opsForm');
        f.elements.kind.onchange=()=>{f.elements.deliveryValue.closest('label').style.display=['출하','반품'].includes(f.elements.kind.value)?'':'none'};
    },
    adjustDelivery(i){
        const e=this.job().events[i];
        this.form('공급가액 확인 · '+e.kind,[['deliveryValue','해당 수량 전체 금액 (원)','number'],['reason','수정 근거']],x=>this.commit('납품액 '+(e.deliveryValue??'미입력')+' → '+x.deliveryValue+' · '+x.reason,(s,j)=>{
            if(OperationBook.locked(s,e.date)||e.voided)throw Error('마감 또는 취소된 기록입니다.');
            j.events[i].deliveryValue=x.deliveryValue;
        }),e);
    },
    retag(i){
        const e=this.job().events[i];
        if(e.allocation)return alert('공수·자재에서 직접 배분한 건의 비목은 원본을 따릅니다.');
        this.form('기존 원가 분류',[['category','비목',OperationBook.categories.map(k=>[k,k])]],x=>this.commit('원가 '+e.category+' → '+x.category,(s,j)=>{
            if(OperationBook.locked(s,e.date)||e.voided)throw Error('마감 또는 취소된 기록입니다.');
            j.events[i].category=x.category;
            j.events[i].desc=e.desc.replace(e.category+' · ',x.category+' · ');
        }),e);
    },
    allocate(labor){
        const job=this.job(),B=OperationBook;
        if(labor&&!job.site)return alert('현장을 먼저 연결하세요.');
        const used=this.state.jobs.flatMap(j=>B.active(j)),sources=[];
        const offer=(id,date,label,units,price)=>{
            const prev=used.filter(e=>e.allocation===id).reduce((s,e)=>s+e.units,0);
            const left=Math.round((units-prev)*1000)/1000;
            if(left>0)sources.push({id,date,label,left,price,sourceUnits:Number(units)});
        };
        if(labor){
            const people=Store.getPersonnel(),days=Store.getSiteGongsuData();
            for(const [id,units] of Object.entries(days)){
                const [person,site,date]=id.split('__');
                if(site!==job.site||!date?.startsWith(this.month))continue;
                const p=people.find(x=>x.id===person);
                if(p)offer('work:'+id,date,p.name+' 공수',units,p.dailyWage);
            }
        }else{
            for(const log of Store.getMaterialLogs().filter(l=>l.type==='out'&&l.date?.startsWith(this.month))){
                const mat=Store.getMaterials().find(m=>m.id===log.materialId);
                offer('stock:'+log.id,log.date,log.materialName+' '+(mat?.unit||''),log.quantity,mat?.unitPrice);
            }
        }
        if(!sources.length)return alert(this.month+' 배분 가능한 '+(labor?'현장 공수':'자재 출고')+'가 없습니다.');
        this.form('원가 배분 · 기존 급여·재고·비용에 재등록하지 않음',[
            ['source','대상 / 잔여량',sources.map((s,i)=>[String(i),s.date+' '+s.label+' · '+s.left])],
            ['units',labor?'공수':'사용량','number'],['price','해당일 적용 단가 확인','number']
        ],x=>{
            const src=sources[+x.source];
            if(!x.units||x.units>src.left||!x.price)return alert('잔여량 및 적용 단가를 확인하세요.');
            this.record({kind:'원가',category:labor?'노무':'재료',allocation:src.id,sourceUnits:src.sourceUnits,units:x.units,price:x.price,date:src.date,
                amount:Math.round(x.units*x.price),desc:src.label+' '+x.units+' × '+this.money(x.price)});
        });
        const f=document.getElementById('opsForm');
        f.elements.source.onchange=()=>{
            const src=sources[+f.elements.source.value];
            f.elements.units.value=src.left;f.elements.price.value=src.price||'';
        };
        f.elements.source.onchange();
    },
    cost(){
        const list=Store.getCosts().filter(c=>c.approvalStatus==='승인'&&c.amount>0);
        this.form('원가 배분 · 지급 장부에는 재등록하지 않습니다',[['date','발생일','date'],['category','비목',OperationBook.categories.map(k=>[k,k])],
            ['costId','승인 비용',[['','직접 원가 · 별도 지급 없음'],...list.map(c=>[c.id,c.date+' '+c.name+' '+this.money(+c.amount)])],true],
            ['amount','이번 배분 원가 (원)','number'],['desc','산정 근거 / 작업 내역']],x=>{
            const c=Store.getCosts().find(v=>v.id===x.costId);
            if(x.costId&&(!c||c.approvalStatus!=='승인'))return alert('승인 내역을 확인하세요.');
            this.record({...x,kind:'원가',limit:c?+c.amount:x.amount,desc:x.category+' · '+(c?.name||'직접')+' · '+x.desc});
        });
    },
    work(){
        this.form('작업일보 · 관리자 포함 공수',[['date','작업일','date'],['desc','작업명'],['day','주간 공수','number'],['night','야간 공수','number'],['manager','관리자','text',true]],x=>this.record({...x,kind:'일보',desc:x.desc+' / 주간 '+x.day+' · 야간 '+x.night+' / '+x.manager}),{night:0});
    },
    safety(){
        this.form('장비 점검 이력',[['date','점검일','date'],['team','반명'],['device','장비명·관리번호'],['person','점검자'],['desc','점검항목'],['result','결과',[['','선택'],['양호','양호'],['불량','불량']]],['note','비고','text',true]],x=>this.record({...x,kind:'안전점검',desc:[x.team,x.device,x.person,x.desc,x.note].join(' · ')}));
    },
    fix(i){
        const reason=prompt('시정조치 내용과 확인자');if(reason?.trim())this.commit('시정조치',(s,j)=>{
            if(OperationBook.locked(s,Store.getToday()))throw Error('현재 월은 마감 상태입니다.');
            j.events[i].fixed=Store.getToday()+' '+reason;
        });
    },
    voidEvent(i){
        const reason=prompt('취소 사유를 입력하세요');if(reason?.trim())this.commit('기록 취소',(s,j)=>{
            const e=j.events[i],b=Store.getBillings();
            if(OperationBook.locked(s,e.date)||b.some(v=>v.sourceEvent===e.id))throw Error('마감 또는 기성 연결된 기록입니다.');
            e.voided=reason;OperationBook.validate(s,j,b);
        });
    },
    lock(){
        const m=this.month;
        if(confirm(m+' 관리대장 내역의 마감 상태를 변경할까요? 기존 회계 장부는 별도로 관리됩니다.'))this.commit(m+' 대장 마감 변경',s=>{s.locks=s.locks.includes(m)?s.locks.filter(x=>x!==m):[...s.locks,m]});
    },
    home(){
        if(!App.isAdminUser())return '';
        const today=Store.getToday(),month=OwnerCash.month||today.slice(0,7);
        const jobs=this.user===App.currentUser?this.state?.jobs:null;
        const bills=Store.getBillings(),rows=[];
        for(const j of jobs||[]){
            const t=OperationBook.totals(j,bills);
            const notes=[j.due&&j.due<today&&t.left>0?'납기 경과 '+j.due:'',t.unbilled>0?'검수 후 미청구 '+t.unbilled+j.unit:'',t.issues?'안전 미조치 '+t.issues+'건':'',t.margin<0?'예상손실 '+this.money(-t.margin):''];
            const docs=OperationBook.active(j).filter(e=>e.kind==='명세서'&&!bills.some(b=>b.sourceEvent===e.id));
            if(docs.length)notes.push('청구 대조 '+docs.length+'건');
            if(notes.some(Boolean))rows.push('<p>'+this.esc(j.number+' · '+j.title+' — '+notes.filter(Boolean).join(' / '))+'</p>');
        }
        return '<section class="bo-sheet"><div class="bo-row"><h3>공사·제작 확인사항</h3><a href="#operations">관리대장 열기 →</a></div>'+
            (jobs?rows.join('')||'연결된 주문에서 발견된 경고가 없습니다.':'<button class="btn btn-secondary" onclick="Ops.load()">납기·미청구·안전 조회</button>')+
            (today.startsWith(month)?'<details><summary>지급일별 부족액 미리보기 · 이번 달</summary><p>오늘 잔액에 내일부터 월말까지 입금일이 정해진 미수금과 지급일이 정해진 승인 미지급 비용만 반영합니다. 급여·세금 등 별도 계획과 연체·보류 건은 제외됩니다.</p><label>오늘 마감 잔액 (원)<input type="number" step="1" oninput="Ops.forecast(this)"></label><output id="opsForecast">잔액을 입력하세요.</output></details>':'')+'</section>';
    },
    forecast(el){
        const today=Store.getToday(),days=new Map(),out=document.getElementById('opsForecast');
        if(!el.value||!el.validity.valid){out.textContent='원 단위 잔액을 입력하세요.';return}
        const add=(d,a)=>{if(d>today&&d.startsWith(today.slice(0,7))&&TradeBook.dateOK(d)&&a)days.set(d,(days.get(d)||0)+a)};
        Store.getBillings().forEach(b=>add(b.expectedDate,Store.billingBalance(b)));
        Store.getCosts().filter(c=>c.approvalStatus==='승인'&&c.paymentStatus==='미지급').forEach(c=>add(c.dueDate,-Number(c.amount)));
        let n=Number(el.value),short=n<0?today:'';
        const lines=Array.from(days.keys()).sort().map(d=>{n+=days.get(d);if(n<0&&!short)short=d;return d+'　'+this.money(n)});
        out.innerText=(short?'첫 부족 예상 '+short:'등록 일정 기준 부족 없음')+'\n'+lines.join('\n')+'\n월말 '+this.money(n);
    },
    migrate(){
        const groups=['COSTS','ESTIMATES','CONTRACTS','BILLINGS'],sites=Store.getSites();
        const patch=groups.map(k=>{
            const data=Store._get(Store.KEYS[k]);
            return {k,data,rows:data.filter(x=>!x.siteId&&x.siteName&&sites.filter(s=>s.name===x.siteName).length===1)};
        });
        const n=patch.reduce((s,p)=>s+p.rows.length,0);
        if(!n)return alert('현장명이 유일하게 일치하는 미연결 자료가 없습니다.');
        if(!confirm('현장명이 한 곳에만 일치하는 '+n+'건에 현장번호를 추가합니다. 백업 파일을 내려받고 진행할까요?'))return;
        this.download(Object.fromEntries(patch.map(p=>[p.k,p.data])), '현장번호_연결전');
        for(const p of patch)if(p.rows.length){
            p.rows.forEach(x=>Store.tagSite(x));Store._set(Store.KEYS[p.k],p.data);
        }
        this.paint();
    },
    download(data,name){
        const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(data)],{type:'application/json'}));a.download=name+'_'+Store.getToday()+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
    },
    backup(){this.download(this.state,'관리대장')},
    async attach(r){
        if(!this.state||this.user!==App.currentUser)await this.load();
        if(!this.state)return;
        const c=OperationBook.client(this.state,r.vendor);
        const list=this.state.jobs.filter(j=>j.client===c?.id);
        if(!list.length){alert('제작·납품에서 거래처와 주문을 등록하세요. 인식한 거래처명은 별칭으로도 연결할 수 있습니다.');App.navigate('operations');return}
        this.form(r.vendor+' · '+this.money(r.amount),[['id','주문 품목',[['','선택'],...list.map(j=>[j.id,j.number+' · '+j.title])]],['name','거래 건명']],x=>{
            this.commit('명세서 연결',s=>{
                const j=s.jobs.find(v=>v.id===x.id);
                const {amount,date,vendor,file,page,vat}=r;
                OperationBook.add(s,j,{id:crypto.randomUUID(),kind:'명세서',amount,date,vendor,file,page,vat,name:x.name,desc:x.name+' · '+file+' '+page+' · 부가세 '+vat},Store.getBillings());
                return j.id;
            });
        },{name:r.name});
    },
    invoice(){
        const j=this.job(),c=this.state.clients.find(c=>c.id===j.client);
        const previous=document.querySelector('#pfWriter form');PFWriter.open(false);if(previous&&previous===document.querySelector('#pfWriter form'))return;
        const f=document.querySelector('#pfWriter form');if(!f)return;
        for(const [k,v] of Object.entries({client:c.name,contact:j.contact,project:j.number+' '+j.title,item0_0:j.title,item0_1:j.drawing,item0_2:j.unit,item0_3:OperationBook.totals(j).left||''})){
            if(f.elements.namedItem(k))f.elements.namedItem(k).value=v;
        }
        f.dispatchEvent(new Event('input'));
    },
    billingFields(b){
        if(!App.isAdminUser()||this.user!==App.currentUser||!this.state)return '';
        this.billSource=b.sourceEvent||'';
        const jobs=this.state.jobs.filter(j=>j.contract);
        return '<label>연결 주문<select class="form-control" id="jobLink">'+this.option([['','연결 안 함'],...jobs.map(j=>[j.id,j.number+' / '+j.title])],b.jobId)+'</select></label>'+
            '<label>금회 검수분 청구 수량<input class="form-control" id="jobQty" type="number" step="0.001" min="0" value="'+this.esc(b.jobQty||'')+'"></label>';
    },
    linkBilling(d,id){
        const old=Store.getBillings().find(x=>x.id===id);
        if(!document.getElementById('jobLink')){
            if(old?.jobId){alert('제작·납품에서 대장을 연 후 수정하세요.');return false}
            return true;
        }
        const key=document.getElementById('jobLink').value;
        if(!key&&!old?.jobId&&!this.billSource)return true;
        const j=this.state.jobs.find(x=>x.id===key),qty=Number(document.getElementById('jobQty').value);
        const bills=Store.getBillings().filter(x=>x.id!==id);
        if(!j||j.contract!==d.contractId||!d.billDate||d.billDate<j.start||!(d.billAmount>0)||!Number.isSafeInteger(Math.round(qty*1000))||Math.round(qty*1000)/1000!==qty||qty<=0||qty>OperationBook.totals(j,bills).unbilled||
           OperationBook.locked(this.state,d.billDate)||OperationBook.locked(this.state,old?.billDate)){
            alert('연결 계약, 청구일, 마감 여부와 검수 후 미청구 수량을 확인하세요.');return false;
        }
        const accepted=OperationBook.totals({...j,events:j.events.filter(e=>e.date<=d.billDate)},bills.filter(b=>b.billDate<=d.billDate));
        if(qty>accepted.unbilled){alert('청구일 기준 검수량이 부족합니다.');return false}
        if(this.billSource&&(!OperationBook.active(j).some(e=>e.id===this.billSource)||bills.some(x=>x.sourceEvent===this.billSource))){
            alert('연결한 명세서와 기존 청구를 확인하세요.');return false;
        }
        Object.assign(d,{jobId:key,jobQty:qty,sourceEvent:this.billSource});return true;
    },
    bill(i){
        const j=this.job(),e=j.events[i],c=this.state.clients.find(c=>c.id===j.client);
        if(!j.contract)return alert('기본정보에서 기성 계약을 먼저 연결하세요.');
        const available=OperationBook.totals(j,Store.getBillings()).unbilled;
        if(available<=0)return alert('검수 완료 후 미청구 수량이 없습니다. 출하와 검수 기록을 확인하세요.');
        Billings.showModal(null,{contractId:j.contract,jobId:j.id,sourceEvent:e?.id||'',billDate:e?.date||Store.getToday(),billAmount:e?.amount||'',primeContractor:c.name});
        document.getElementById('blMemo').value=e?.desc||j.title;
        document.getElementById('jobQty').placeholder='현재 미청구 '+available+j.unit;
        if(e){
            const info=document.createElement('p');
            info.textContent=e.page+' · 부가세 '+e.vat+' · 세금 포함 청구액과 실제 청구일을 확인하세요.';
            document.getElementById('blAmount').after(info);
        }
        Billings.onContractChange();
    }
};
