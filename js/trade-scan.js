// 금액은 문서에 적힌 원 단위만 읽고 장부 등록은 기존 결재 절차를 따른다.
var TradeScan={
    parse(raw){
        const t=raw.normalize('NFKC').replace(/\s/g,'').replace(/，/g,',');
        const kind=/기성(?:금|고)?(?:청구|신청)|금회(?:기성|청구)/.test(t)?'기성청구':
            /견적서|견적금액/.test(t)?'견적':/거래명세(?:서|표)|거래내역서/.test(t)?'거래명세':/지출결의서|매입명세서|비용청구서|지급요청서/.test(t)?'지출증빙':/송장/.test(t)?'송장':'기타';
        const d=t.match(/(?:작성일자?|청구일자?|거래일자?|견적일자?)[:：]?(20\d\d)[년./-](\d{1,2})[월./-](\d{1,2})/)||
            t.match(/(20\d\d)[년./-](\d{1,2})[월./-](\d{1,2})/);
        let date=d?d[1]+'-'+d[2].padStart(2,'0')+'-'+d[3].padStart(2,'0'):'';
        if(date&&(!Number.isFinite(Date.parse(date))||new Date(date).toISOString().slice(0,10)!==date))date='';
        const lines=raw.split('\n').map(l=>l.replace(/\s/g,''));
        const client=lines.map(l=>l.match(/^(?:수신처?|거래처|발주처|공급받는자)?[:：]?(.{2,40}?)(?:貴|귀중|귀하)/)).find(m=>m&&!/담당자|부장|과장/.test(m[1]));
        const vendor=client?.[1]||lines.map(l=>l.match(/^(?:거래처|발주처|수신처|공급받는자)[:：]?(.{2,40})$/)).find(Boolean)?.[1]||t.match(/(?:거래처|발주처|수신처|공급받는자)[:：]([^:：]{2,24}?)(?=등록번호|사업자|공급자|담당자|주소|전화)/)?.[1]||'';
        const supplier=lines.map(l=>l.match(/^(?:공급자|매입처|지급처)[:：]?(.{2,40})$/)).find(Boolean)?.[1]||'';
        const name=lines.map(l=>l.match(/(?:거래건명|공사명|건명|품의명)[:：]?(.{1,80})/)).find(Boolean)?.[1]?.split(/(?:상호|등록번호|공급자|사업자번호)/)[0]||'';
        const patterns=kind==='기성청구'?['(?:금회|이번회|당월)(?:기성고?|기성금|기성공사)?(?:청구|지급|신청)?(?:금액|액|금)','(?<!누계|누적|전회|기성누계|누계기성|전회기성|기청구|계약)청구금액']:
            ['총합계금액|총견적금액|총청구금액|최종금액|합계금액|총합계|총액|견적금액|청구금액|지급금액','합계'];
        let amount=0,evidence='';
        if(!['송장','기타'].includes(kind))for(const pat of patterns){
            const hits=[...t.matchAll(new RegExp('('+pat+')(?:[:：₩￦금원정]|일금|[(]원[)])*([0-9]{1,3}(?:,[0-9]{3})+|[0-9]+)(?![0-9,.만원억천])','g'))];
            if(!hits.length)continue;
            if(hits.some(m=>/^\|\d/.test(t.slice(m.index+m[0].length)))){evidence='합계 옆의 여러 숫자 확인 필요';break;}
            evidence=hits.map(m=>m[0]).join(' · ').slice(0,150);
            if(new Set(hits.map(m=>m[2])).size===1)amount=Number(hits[0][2].replaceAll(',',''));
            break;
        }
        if(/단위[:：]?(?:천|만|백만)원/.test(t)||!Number.isSafeInteger(amount))amount=0;
        const vat=/(부가세|부가가치세|VAT)[:：]?(별도|포함)/i.exec(t);
        const ours=/플랜트팩토리/.test(t);
        const type=!amount||!date?'검토':kind==='견적'?'견적':kind==='지출증빙'||/플랜트팩토리/.test(vendor)?'지출':ours&&vendor?'청구':'검토';
        return {kind,amount,date,vendor:type==='지출'?(/플랜트팩토리/.test(supplier)?'':supplier):vendor,name,type,evidence,vat:vat?vat[2]:'미확인'};
    },
    async read(file,add,ocr,alive,quick=false){
        const base=new URL('js/import-lib/',document.baseURI).href;
        if(file.size>50*1024*1024)throw Error('50MB 초과');
        if(/\.xml$/i.test(file.name)){
            if(file.size>5000000)throw Error('XML');
            add('1건','','',null,DirectProof.xml(await file.text()));return;
        }
        if(/\.(png|jpe?g)$/i.test(file.name)){add('1장',await DirectProof.scanPhoto(file),'사진 OCR · 검토 필요');return}
        if(/\.xlsx?$/i.test(file.name)){
            if(!window.XLSX)await TimeSheet.script('xlsx.full.min.js');
            const wb=XLSX.read(await file.arrayBuffer(),{cellDates:true,sheetRows:5001});
            for(const [i,key] of wb.SheetNames.entries()){
                if(wb.Workbook?.Sheets?.[i]?.Hidden)continue;
                const sheet=wb.Sheets[key];
                if(sheet['!fullref']){add(key,'','5000행 초과 · 직접 확인');continue}
                const rows=XLSX.utils.sheet_to_json(sheet,{header:1,raw:true,blankrows:true});
                const proofRows=DirectProof.list(rows.map(r=>r.map(v=>v instanceof Date?v.toLocaleDateString('sv-SE'):v)),file.name);
                if(proofRows){for(const p of proofRows)add(key+' '+p.row+'행','','',null,p);continue}
                const jobs=Ops.productionRows(rows);
                if(jobs){add(key,'','',jobs);continue}
                add(key,rows.map(r=>r.map(c=>c instanceof Date?[c.getFullYear(),String(c.getMonth()+1).padStart(2,'0'),String(c.getDate()).padStart(2,'0')].join('-'):c).join(' ').replace(/(\d) +(?=\d)/g,'$1|')).join('\n'));
            }
            return;
        }
        if(!/\.pdf$/i.test(file.name))throw Error('PDF 또는 Excel만 가능');
        const lib=await import('./import-lib/pdf.min.mjs');
        lib.GlobalWorkerOptions.workerSrc=base+'pdf.worker.min.mjs';
        const pdf=await lib.getDocument({data:await file.arrayBuffer(),isEvalSupported:false}).promise;
        let worker,hasTrade=false;
        try{
            for(let i=1;i<=pdf.numPages&&alive();i++){
                const page=await pdf.getPage(i),lines=[];
                for(const t of (await page.getTextContent()).items){
                    if(!t.str?.trim())continue;
                    const y=t.transform[5];
                    let line=lines.find(l=>Math.abs(l.y-y)<3);
                    if(!line){line={y,items:[]};lines.push(line)}
                    line.items.push(t);
                }
                let raw=lines.sort((a,b)=>b.y-a.y).map(l=>l.items.sort((a,b)=>a.transform[4]-b.transform[4]).map(t=>t.str).join(' ')).join('\n');
                let note='';
                if(quick&&hasTrade&&!raw.trim()&&ocr){add(i+'쪽','','사진 인식 대기');page.cleanup();continue}
                if((!raw||(!/\d{3}/.test(raw)&&raw.length<60)||(/거래명세|세금계산서/.test(file.name)&&raw.length<140&&!/합계|공급가액/.test(raw)))&&ocr){
                    if(!window.Tesseract)await TimeSheet.script('tesseract.min.js');
                    if(!worker)worker=await Tesseract.createWorker('kor',1,{workerPath:base+'worker.min.js',corePath:base+'tesseract-core-lstm.wasm.js',langPath:base.slice(0,-1),workerBlobURL:false});
                    const canvas=document.createElement('canvas'),size=page.getViewport({scale:1});
                    const viewport=page.getViewport({scale:Math.min(2,2200/Math.max(size.width,size.height))});
                    canvas.width=viewport.width;canvas.height=viewport.height;
                    await page.render({canvasContext:canvas.getContext('2d'),viewport}).promise;
                    raw=[raw,(await worker.recognize(canvas)).data.text].filter(Boolean).join('\n');
                    note='스캔 · 검토 필요';
                }
                if(/거래명세|세금계산서/.test(raw.replace(/\s/g,''))&&/합계|공급가액/.test(raw.replace(/\s/g,'')))hasTrade=true;
                add(i+'쪽',raw,note||(!raw?'이미지 · 미집계':''));
                page.cleanup();
            }
        }finally{await worker?.terminate();await pdf.destroy()}
    },
    mount(content,old){
        if(!App.isAdminUser()||!['operations','templates','billings','costs','estimates','documents','cash','inbox'].includes(App.currentPage))return;
        if(old&&old.owner===App.currentUser&&old.company===App.currentUser.companyId&&old.page===App.currentPage){
            content.prepend(old);this.draw(old);return;
        }
        if(this.panel?.owner===App.currentUser&&this.panel.company===App.currentUser.companyId){content.prepend(this.panel);this.draw(this.panel);return;}
        const box=document.createElement('section');this.panel=box;box.company=App.currentUser.companyId;
        box.className='bo-sheet';box.id='tradePanel';box.rowsData=[];box.owner=App.currentUser;box.page=App.currentPage;
        box.innerHTML='<div class="bo-drop"><h3>거래명세서 · 세금계산서 자동 입력</h3><p>PDF · Excel · XML · JPG · PNG를 끌어 놓거나 선택하세요. 기성청구서·견적서·제작대장도 지원합니다.</p>'+
            '<div class="bo-row"><input aria-label="거래 서류 선택" id="tradeFiles" type="file" multiple accept=".pdf,.xlsx,.xls,.xml,.jpg,.jpeg,.png"><label><input type="checkbox" checked>스캔 PDF 문자 인식</label><button class="btn btn-secondary">목록 비우기</button><button class="btn btn-secondary" onclick="Ops.keep()">제작·납품 검토함에 저장</button></div></div>'+
            '<small>거래처와 금액을 확인하고 증빙함 저장을 누르면 이미지와 숫자가 등록됩니다. 장부 반영은 증빙함에서 진행하세요. 원본은 서버에 저장되지 않습니다. 미저장 목록은 새로고침 시 사라집니다. 검토함은 제작·납품에서 다시 열 수 있습니다.</small>'+
            '<p id="tradeStatus" role="status"></p><div id="tradeTotals"></div><div id="tradeReview"></div>';
        content.prepend(box);
        PurchaseFlow.paint(box);
        const input=box.querySelector('#tradeFiles'),status=box.querySelector('p[role]'),clear=box.querySelector('button');
        clear.onclick=()=>{box.rowsData=[];status.textContent='';this.draw(box)};
        const zone=box.querySelector('.bo-drop');
        box.ondragover=e=>{e.preventDefault();zone.classList.add('over')};
        box.ondragleave=e=>{if(!box.contains(e.relatedTarget))zone.classList.remove('over')};
        box.ondrop=e=>{e.preventDefault();zone.classList.remove('over');if(!input.disabled&&!box.saving)load(Array.from(e.dataTransfer.files))};
        box.readPhotos=()=>load([...new Set(box.rowsData.filter(r=>r.note==='사진 인식 대기').map(r=>r.sourceFile))],true);
        input.onchange=()=>load(Array.from(input.files));
        const load=async (files,full=false)=>{
            if(input.disabled||!files.length)return;
            const ocr=box.querySelector('[type=checkbox]').checked;
            input.disabled=clear.disabled=true;
            const issues=[];
            try{
                for(const file of files){
                    status.textContent=file.name+' 읽는 중…';
                    const batch=[];
                    try{
                        await this.read(file,(page,raw,note,jobs,proof)=>{
                            const row=this.parse(raw);if(jobs)row.jobs=jobs;
                            if(!jobs&&(proof||/거래명세|거래내역서|세금계산서|전자계산서/.test(DirectProof.norm(raw+file.name))||['costs','inbox'].includes(App.currentPage)&&row.kind==='기타')){
                                Object.assign(row,{proof:true,preview:raw,method:note?'OCR':/\.xls/i.test(file.name)?'표':'문자'},proof||DirectProof.parse(raw,file.name,row));
                                if(row.kind==='기타')row.kind='기타 증빙';
                            }else if(note)row.type='검토';
                            if(['costs','inbox'].includes(App.currentPage))PurchaseFlow.prepare(Object.assign(row,{file:file.name}),raw,Store.getToday());
                            batch.push({...row,page,file:file.name,note,sourceFile:file});
                            status.textContent=file.name+' · '+page+' 확인 중…';
                        },ocr,()=>this.panel===box,!full&&App.currentPage==='costs');
                        for(const row of batch){
                            row.multi=batch.length>1;
                            if(row.proof){
                                const hash=await DirectProof.fileKey(row);
                                row.sourceId=hash;
                                const paused=box.rowsData.find(x=>x.sourceId===hash&&x.note==='사진 인식 대기');
                                if(full&&(!paused||paused.saved||paused.editing))continue;
                                if(full){Object.assign(paused,row);continue}
                                if(box.rowsData.some(x=>x.sourceId===hash)){issues.push(file.name+' · 이미 목록에 있습니다.');continue}
                            }
                            const prior=box.rowsData.find(x=>!x.sourceFile&&x.file===row.file&&x.page===row.page&&x.amount===row.amount&&x.date===row.date&&x.vendor===row.vendor&&x.name===row.name);
                            if(prior)Object.assign(prior,row);else box.rowsData.push(row);
                        }
                    }catch(e){issues.push(file.name+' 읽기 실패 · 파일 형식, 크기(50MB), 암호를 확인하세요.')}
                    if(this.panel!==box)return;
                }
                if(App.currentPage==='costs'&&files.length&&box.rowsData.length){
                    const recent=box.rowsData.slice().reverse().find(r=>r.proof&&r.amount&&TradeBook.dateOK(r.date))||box.rowsData.at(-1);
                    if(recent?.proof&&['청구','지출'].includes(recent.type)&&TradeBook.dateOK(recent.date))PurchaseFlow.month=recent.date.slice(0,7);
                }
                status.textContent=box.rowsData.length+'건 확인　'+issues.join(' / ');
                this.draw(box);
            }finally{input.value='';input.disabled=clear.disabled=false}
        };
    },
    draw(box){
        PurchaseFlow.paint(box);
        const expanded=box.querySelector('#tradeReview details')?.open;
        const totals=box.querySelector('#tradeTotals'),review=box.querySelector('#tradeReview');
        totals.replaceChildren();review.replaceChildren();
        if(!box.rowsData.length)return;
        const groups=new Map(),seen=new Set(),bills=Store.getBillings(),costs=Store.getCosts();
        const excluded=document.createElement('details');
        excluded.open=!!expanded;
        const summary=document.createElement('summary');excluded.append(summary);
        const amount=n=>n?n.toLocaleString('ko-KR')+'원':'자료 없음';
        let count=0;const ready=[];
        const proofNotes=PurchaseFlow.view(Store.getToday().slice(0,7)).notes;
        for(const r of box.rowsData){
            if(r.jobs){
                const group=document.createElement('details');group.open=true;
                const heading=document.createElement('summary');heading.textContent=r.file+' · '+r.page+' 제작대장 '+r.jobs.length+'건 / 주문번호와 단위를 검토해 등록하세요. 납품 상태는 비고에만 반영됩니다.';
                group.append(heading);
                for(const j of r.jobs){
                    const row=document.createElement('div');row.className='trade-line';
                    row.textContent=[j.row+'행',j.start||'접수일 확인',j.vendor||'거래처 확인',j.title||j.drawing,j.qty||'수량 확인',j.note].join(' · ')+' ';
                    const btn=document.createElement('button');btn.className='btn btn-secondary';btn.textContent='주문 작성';btn.onclick=()=>Ops.importJob(j);
                    row.append(btn);group.append(row);
                }
                review.append(group);continue;
            }
            const line=document.createElement('div');
            line.className='trade-line';
            const title=document.createElement('strong');
            title.textContent=[r.file,r.page,r.kind,r.name,r.note].filter(Boolean).join(' · ');
            line.append(title);
            if(r.sourceFile&&/\.pdf$/i.test(r.file)){
                const open=document.createElement('button');open.className='btn btn-secondary';open.textContent='원본 '+r.page;
                open.onclick=()=>{const url=URL.createObjectURL(r.sourceFile);window.open(url+'#page='+parseInt(r.page),'_blank','noopener');setTimeout(()=>URL.revokeObjectURL(url),120000)};
                line.append(' ',open);
            }
            const key=[r.date,r.vendor.replace(/\s/g,''),r.amount,r.type,r.name.replace(/\s/g,'')].join('|');
            const valid=r.date&&Number.isSafeInteger(r.amount)&&r.amount>0&&r.type!=='검토';
            const posted=r.type==='청구'?bills.some(b=>b.billDate===r.date&&+b.billAmount===r.amount):
                r.type==='지출'&&costs.some(c=>c.date===r.date&&+c.amount===r.amount);
            const duplicate=valid&&seen.has(key);
            if(valid)seen.add(key);
            const included=valid&&!duplicate&&!r.hold&&(!r.proof||!DirectProof.problem(r));
            if(included){
                if(r.proof&&!r.busy&&!r.saved&&r.sourceFile&&!proofNotes.has(r))ready.push(r);
                const group=r.date.slice(0,7)+' · '+(r.vendor||'거래처 미확인');
                if(!groups.has(group))groups.set(group,{청구:0,지출:0,견적:0});
                groups.get(group)[r.type]+=r.amount;
            }
            const info=document.createElement('div');
            const linked=Ops.state&&Ops.user===App.currentUser&&Ops.state.jobs.some(j=>OperationBook.active(j).some(e=>e.kind==='명세서'&&OperationBook.fingerprint(Ops.state,e)===OperationBook.fingerprint(Ops.state,r)));
            info.textContent=[r.proof?DirectProof.problem(r):'',linked?'주문 연결됨 · 재등록 주의':'',r.evidence,'부가세 '+r.vat,duplicate?'중복 의심 · 제외':!included?'집계 제외':'',posted?'장부에 같은 날짜·금액 있음':''].filter(Boolean).join('　');
            line.append(info);
            const fields=document.createElement('div');fields.className='bo-row';line.append(fields);
            if(duplicate){
                const toggle=document.createElement('button');toggle.className='btn btn-secondary';
                toggle.textContent='별도 거래 구분번호 입력';
                toggle.onclick=()=>{
                    const number=prompt('원본을 확인한 뒤 다른 거래인 경우에만 송장 또는 발주 번호를 입력하세요.');
                    if(number?.trim()){r.name=[r.name,number.trim()].join(' · ');this.draw(box)}
                };
                fields.append(toggle);
            }
            for(const [k,label,type] of [['type','구분','select'],['date','문서일','date'],['vendor','거래처','text'],...(r.proof?[['supply','공급가액','number'],['tax','세액','number']]:[]),['amount',r.proof?'합계(원)':'문서 금액(원)','number']]){
                const l=document.createElement('label');l.textContent=label;
                const el=document.createElement(type==='select'?'select':'input');
                if(type==='select')for(const option of (r.proof?['검토','청구','지출']:['검토','청구','지출','견적']))el.add(new Option(r.proof?({청구:'매출',지출:'매입'}[option]||option):option,option));
                else el.type=type;
                el.value=r[k]??'';
                el.onchange=()=>{
                    if(k==='amount')r.hold=false;
                    if(k==='type')r.directionGuess=false;
                    r[k]=type==='number'?(el.value===''?null:Number(el.value)):el.value.trim();
                    if(r.proof&&['supply','tax'].includes(k)&&!r.amount&&r.supply!=null&&r.tax!=null)r.amount=r.supply+r.tax;
                    this.draw(box);
                };
                l.append(el);fields.append(l);
            }
            if(included&&!linked&&r.type==='청구'){
                const reviewBtn=document.createElement('button');reviewBtn.className='btn btn-secondary';reviewBtn.textContent='주문에 연결';
                reviewBtn.onclick=()=>Ops.attach(r);fields.append(reviewBtn);
            }
            if(r.proof&&r.sourceFile)DirectProof.controls(box,r,line,fields,duplicate||proofNotes.has(r));
            if(included&&!linked&&r.type!=='견적'&&!r.saved&&(!r.proof||r.kind==='거래명세서')){
                const btn=document.createElement('button');btn.className='btn btn-primary';
                btn.textContent=r.type==='청구'?'기성청구 작성':'비용 작성';
                btn.onclick=()=>{
                    if(posted&&!confirm('같은 날짜와 금액의 장부 내역이 있습니다. 별도 거래가 맞습니까?'))return;
                    const memo=[r.kind,r.name,r.page,'부가세 '+r.vat].join(' ');
                    if(r.type==='청구'){
                        Billings.showModal();
                        for(const [id,v] of Object.entries({blPrime:r.vendor,blAmount:r.amount,blDate:r.date,blMemo:memo}))document.getElementById(id).value=v;
                    }else{
                        Costs.showAddModal();
                        for(const [id,v] of Object.entries({costName:r.name||r.kind,costVendor:r.vendor,costAmount:r.amount,costDate:r.date,costMemo:memo}))document.getElementById(id).value=v;
                    }
                };
                fields.append(btn);
            }
            if((!valid||duplicate)&&!r.proof){excluded.append(line);count++}else review.append(line);
        }
        if(count){summary.textContent='미집계 '+count+'건 · 송장, 이미지, 미인식 및 중복 확인';review.append(excluded)}
        const months=new Map();
        for(const [key,g] of groups){
            const m=key.slice(0,7);
            if(!months.has(m))months.set(m,{청구:0,지출:0,견적:0});
            for(const k of Object.keys(g))months.get(m)[k]+=g[k];
        }
        const output=document.createElement('output');
        for(const [m,g] of months){
            const head=document.createElement('h3');
            head.textContent=m+' 전체　청구 '+amount(g.청구)+'　지출 '+amount(g.지출)+'　견적 '+amount(g.견적);
            output.append(head);
        }
        for(const [key,g] of Array.from(groups).sort(([a],[b])=>a.localeCompare(b))){
            const p=document.createElement('div');
            p.textContent=key+'　청구 '+amount(g.청구)+'　지출 '+amount(g.지출)+'　견적 '+amount(g.견적);
            output.append(p);
        }
        if(!groups.size&&!box.rowsData.some(r=>r.jobs))output.textContent='집계 가능한 금액이 없습니다. 미집계 내역을 확인하세요.';
        totals.append(output);
        if(ready.length>1)DirectProof.bulk(box,ready,totals);
        const note=document.createElement('small');
        note.textContent='문서일 기준 예상액 · 입출금 실적과 다릅니다. 견적은 별도입니다. 명세서와 기성청구서가 같은 거래면 하나를 검토로 변경하세요. 저장 전 부가세 포함 총액과 거래 방향을 확인하세요.';
        totals.append(note);
    }
};
