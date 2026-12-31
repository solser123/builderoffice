var OfficeFiles={
    valid:function(box){return box.isConnected&&(box.dataset.kind===App.currentPage||App.currentPage==='costs'&&box.dataset.kind==='inbox')&&box.company===App.currentUser?.companyId&&(box.dataset.kind==='templates'||App.isAdminUser());},
    render:function(){
        var mail=['costs','inbox'].includes(App.currentPage),admin=App.isAdminUser();
        if(mail&&!admin)return '';
        var head=mail?'<h2>메일 증빙함</h2><p>원본은 네이버에 보관합니다. 증빙 이미지와 자동 인식한 금액을 대조하세요. 엑셀은 표, XML은 금액 요약으로 표시합니다. 검토 완료는 비용 등록이나 세무 신고에 반영되지 않습니다.</p><small>수집기 연결용 회사 ID　'+Store.escapeHtml(App.currentUser.companyId||'')+' · 사무실 PC에서 별도로 연결해야 합니다. 비밀번호를 이 화면에 입력하지 마세요.</small><details><summary>네이버 단체메일 연결 방법</summary><p>기존 단체메일 주소로 수집기를 실행하고 폴더명은 Enter를 눌러 받은메일함(INBOX)을 선택하세요. 자동 분류된 메일은 해당 폴더를 지정하세요. IMAP과 앱 비밀번호 사용이 가능하면 사무실 PC 수집기가 10분마다 읽습니다. 최초 조회는 최근 3개월입니다.</p><p>IMAP이 없으면 전용 메일함을 ZIP으로 백업해 PC 전용 폴더에 저장하세요. 수집기를 백업 모드로 실행하면 ZIP 속 EML과 개별 EML에서 증빙을 가져옵니다. 메일 백업은 직접 해야 합니다.</p><p>매입·매출은 메일 제목과 파일명 기준의 후보입니다. 링크형 계산서는 직접 확인하세요.</p></details>':
            '<h2>공용 양식함</h2><p>입력한 내용을 회사 양식에 맞춰 파일로 내려받으세요.</p>'+PFWriter.render()+'<hr><h3>자료 입력용 양식</h3>'+
            '<div class="bo-row"><button class="btn btn-primary" onclick="OfficeFiles.sample(0)">공수 입력 엑셀</button><button class="btn btn-secondary" onclick="OfficeFiles.sample(1)">거래명세서 엑셀</button><a href="https://www.law.go.kr/" target="_blank" rel="noopener">국가법령정보센터 · 별표/서식 검색</a></div>'+
            '<p>공수 입력 엑셀은 <a href="#personnel">인사·노무 → 공수 입력</a>에서 불러옵니다. 거래명세서는 아래에서 작성값을 확인합니다.</p>'+
            '<label>거래명세서 양식 확인<input type="file" accept=".xlsx" onchange="OfficeFiles.inspect(this)"></label><output id="checkForm">작성한 거래명세서를 선택하면 합계와 오류 행을 확인합니다.</output>';
        return '<section class="bo-sheet">'+head+'</section><section class="bo-sheet" id="library" data-kind="'+(mail?'inbox':App.currentPage)+'">'+
            (!mail&&admin?'<details><summary>회사 양식 등록</summary><p>회사 구성원이 다운로드할 수 있습니다. 개인정보가 없는 빈 서식만 등록하세요.</p><div class="bo-row"><select aria-label="분류" id="formKind">'+['합의서','법정 서식','계약·기성','인사·노무','안전','경리','기타'].map(x=>'<option>'+x+'</option>').join('')+'</select><input aria-label="양식 파일" id="formFile" type="file" accept=".pdf,.doc,.docx,.hwp,.hwpx,.xls,.xlsx,.pptx"><button class="btn btn-primary" onclick="OfficeFiles.add(this)">올리기</button></div><small>PDF, 한글, 워드, 엑셀, PPTX · 20MB 이하</small></details>':'')+
            '<div class="bo-row"><input type="search" id="librarySearch" placeholder="파일명·분류·발신자·거래처·현장 검색" oninput="OfficeFiles.draw()">'+(mail?'<input type="month" aria-label="메일 작성월" id="mailMonth" onchange="OfficeFiles.draw()"><select id="mailType" aria-label="거래 방향" onchange="OfficeFiles.draw()"><option value="">매입·매출 전체</option><option>매입</option><option>매출</option><option>미확인</option></select><select aria-label="검토 상태" id="mailState" onchange="OfficeFiles.draw()"><option value="">전체</option><option value="pending">검토 대기</option><option value="checked">검토 완료</option><option value="ignored">제외</option></select>':'')+'<button class="btn btn-secondary" onclick="OfficeFiles.reload()">새로고침</button></div><p role="status"></p><div id="libraryList"></div></section>';
    },
    sample:async function(i){
        if(!window.XLSX)await TimeSheet.script('xlsx.full.min.js');
        var title=['공수 입력','거래명세서','합의서 초안'][i];
        var rows=[[['날짜','성명','공수']],[['거래일','거래처','현장','품목','수량','단가','공급가액','세액','합계금액']],
            [['합의서 · 사내 검토용'],['작성일'],['현장명'],['당사자 1'],['당사자 2'],['합의 대상'],['합의 내용'],['이행 기한'],['지급 조건'],['추가 약정'],['첨부 자료'],['당사자 1 서명'],['당사자 2 서명']]][i];
        var book=XLSX.utils.book_new(),sheet=XLSX.utils.aoa_to_sheet(rows);
        sheet['!cols']=i===2?[{wch:28},{wch:70}]:rows[0].map(()=>({wch:20}));
        XLSX.utils.book_append_sheet(book,sheet,title);XLSX.writeFile(book,'빌더오피스 '+title+'.xlsx');
    },
    inspect:async function(input){
        var file=input.files[0],box=document.getElementById('checkForm');if(!file)return;
        try{
            if(file.size>20971520)throw Error();
            if(!window.XLSX)await TimeSheet.script('xlsx.full.min.js');
            var sheet=XLSX.read(await file.arrayBuffer(),{sheetRows:5002}).Sheets['거래명세서'];
            var rows=XLSX.utils.sheet_to_json(sheet,{header:1,defval:''});
            if(rows.length>5001||rows.shift().join('|')!=='거래일|거래처|현장|품목|수량|단가|공급가액|세액|합계금액')throw Error();
            var sum=0,errors=[],count=0;
            rows.forEach((r,j)=>{
                if(!r.some(x=>x!==''))return;
                var date=typeof r[0]==='number'?XLSX.SSF.format('yyyy-mm-dd',r[0]):r[0];
                if(!TradeBook.dateOK(date)||!r[1]||!r[3]||![6,7,8].every(k=>Number.isSafeInteger(r[k]))||r[6]+r[7]!==r[8])errors.push(j+2);
                else{count++;sum+=r[8];}
            });
            box.textContent='정상 '+count+'행 · 합계 '+sum.toLocaleString()+'원 · 오류 '+errors.length+'행 '+errors.slice(0,15).join(', ')+' · 장부에 저장되지 않습니다.';
        }catch(e){box.textContent='거래명세서 양식, 열 제목, 5천 행 및 20MB 제한을 확인하세요.';}
    },
    stop:function(){document.getElementById("mailPosting")?.close();this.unsubscribe?.();this.unsubscribe=null;},
    reload:async function(){
        this.stop();
        var box=document.getElementById('library');if(!box)return;
        box.company=App.currentUser?.companyId;
        if(!this.valid(box))return;
        box.path='officeFiles/'+box.company+'/'+box.dataset.kind;
        var msg=box.querySelector('p[role=status]');msg.textContent='조회 중…';
        try{
            const show=snap=>{
                if(!this.valid(box))return;
                box.rows=snap.docs.map(d=>({...d.data(),id:d.id})).sort((a,b)=>(b.at?.seconds||0)-(a.at?.seconds||0));
                msg.textContent=box.dataset.kind==='inbox'?'증빙 목록 자동 갱신 중 · PC 수집기 실행 여부는 사무실 PC에서 확인하세요.':'';
                this.draw();
            };
            const ref=FB.collection(box.path);
            if(box.dataset.kind==='inbox'){
                this.unsubscribe=FB.onSnapshot(ref,{includeMetadataChanges:true},snap=>{
                    if(!this.valid(box))return;
                    if(snap.metadata.fromCache){msg.textContent='서버 연결 확인 중 · 목록이 최신 상태가 아닐 수 있습니다.';return;}
                    show(snap);
                },()=>{
                    if(!this.valid(box))return;
                    box.rows=[];this.draw();
                    msg.textContent='자동 갱신 중단 · 권한과 연결을 확인한 뒤 새로고침하세요.';
                });
            }else show(await FB.getDocsFromServer(ref));
        }catch(e){msg.textContent='조회하지 못했습니다. 회사 권한과 연결 상태를 확인하세요.';}
    },
    draw:function(){
        var box=document.getElementById('library');if(!box||!this.valid(box)||!box.rows)return;
        var q=document.getElementById('librarySearch').value.trim().toLowerCase(),state=document.getElementById('mailState')?.value;
        var month=document.getElementById('mailMonth')?.value,type=document.getElementById('mailType')?.value;
        const linked=x=>x.linkedId&&MailLedger.rows(x.linkedKind==='billings').find(r=>r.id===x.linkedId);
        const direction=x=>x.linkedId?(x.linkedKind==='billings'?'매출':'매입'):(x.category.match(/^매입|^매출/)?.[0]||'미확인');
        var mail=box.dataset.kind==='inbox',rows=box.rows.filter(x=>(!month||x.date?.startsWith(month))&&(!type||direction(x)===type)&&(!state||x.status===state)&&[x.name,x.category,x.sender,x.vendor,...(mail&&q&&linked(x)?[MailLedger.vendor(linked(x),x.linkedKind==='billings'),linked(x).siteName]:[])].join(' ').toLowerCase().includes(q));
        var list=document.getElementById('libraryList');list.replaceChildren();
        list.textContent=rows.length+'건'+(mail?' · 전체 검토 대기 '+box.rows.filter(x=>x.status==='pending').length+'건':'');
        if(mail)MailLedger.draw(list,rows);
        rows.forEach(x=>{
            var item=document.createElement('div');item.className='bo-row file-entry';item.dataset.record=x.id;
            var label=document.createElement('span');label.textContent=[x.date,x.category,x.forecastSite,x.account,x.vendor,x.sender,x.name,Math.ceil(x.size/1024)+' KB'].filter(Boolean).join(' · ');item.appendChild(label);
            function btn(title,fn){
                var b=document.createElement('button');b.textContent=title;b.className='btn btn-secondary btn-sm';
                b.onclick=async function(){if(!OfficeFiles.valid(box))return;b.disabled=true;try{await fn();}catch(e){alert('처리 실패 · 파일과 회사 권한을 확인하세요.');}finally{b.disabled=false;}};
                item.appendChild(b);
            }
            var ref=FB.doc(box.path,x.id),file=FB.storageRef(box.path+'/'+x.id);
            if(mail&&x.imageHash){
                const fields=[['supply','공급가액'],['tax','세액'],['total','합계']];
                const info=document.createElement('strong');
                info.textContent=x.method+' · '+fields.map(([k,n])=>n+' '+(x[k]==null?'확인 필요':x[k].toLocaleString('ko-KR')+'원')).join('  /  ');
                info.style.flexBasis='100%';item.appendChild(info);
                const panel=document.createElement('div');panel.hidden=true;panel.style.width='100%';
                btn(x.linkedId?'증빙 이미지 보기':'이미지 확인 · 금액 수정',async()=>{
                    if(panel.childElementCount){panel.hidden=!panel.hidden;return;}
                    const bytes=await FB.getBytes(file,20971520);
                    if(await this.digest(bytes)!==x.imageHash||!this.valid(box))throw Error();
                    const img=new Image();img.alt='증빙 이미지';img.style.cssText='display:block;width:100%;max-width:1250px';
                    const src=URL.createObjectURL(new Blob([bytes],{type:'image/jpeg'}));
                    img.onload=img.onerror=()=>URL.revokeObjectURL(src);img.src=src;
                    const inputs={},form=document.createElement('form');form.className='bo-row';
                    for(const [k,n] of fields){
                        const l=document.createElement('label'),a=inputs[k]=document.createElement('input');
                        l.textContent=n+' (원) ';a.type='number';a.step='1';a.value=x[k]??'';a.placeholder='미확인';
                        a.min='-999999999999999';a.max='999999999999999';l.append(a);form.append(l);
                    }
                    const save=document.createElement('button');save.className='btn btn-primary';save.textContent='금액 저장 · 검토 대기';form.append(save);
                    form.onsubmit=async e=>{
                        e.preventDefault();if(!this.valid(box))return;
                        const vals=Object.fromEntries(fields.map(([k])=>[k,inputs[k].value===''?null:inputs[k].valueAsNumber]));
                        if(vals.supply!=null&&vals.tax!=null){
                            const sum=vals.supply+vals.tax;
                            if(vals.total==null)vals.total=sum;
                            if(vals.total!==sum)return alert('공급가액과 세액을 더한 금액이 합계와 다릅니다.');
                        }
                        save.disabled=true;
                        try{await FB.updateDoc(ref,{...vals,status:'pending'});}
                        catch{alert('금액 저장에 실패했습니다. 새로고침 후 확인하세요.');}
                        finally{save.disabled=false;}
                    };
                    if(!x.linkedId)panel.append(form);panel.append(img);panel.hidden=false;
                });
                item.append(panel);
            }else btn('다운로드',async()=>{
                var bytes=await FB.getBytes(file,20971520);
                if(!this.valid(box)||await this.digest(bytes)!==x.id)throw Error();
                var a=document.createElement('a');a.download=x.name.replace(/[\\/:*?"<>|\u0000-\u001f\u202a-\u202e]/g,'_');a.href=URL.createObjectURL(new Blob([bytes]));a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000);
            });
            if(mail){
                var options={pending:'검토 대기',checked:'검토 완료',ignored:'제외'};
                var status=document.createElement('b');status.textContent=options[x.status];item.appendChild(status);
                if(x.linkedId){
                    const sale=x.linkedKind==='billings',r=MailLedger.rows(sale).find(v=>v.id===x.linkedId);
                    status.textContent=r?(sale?'매출':'매입')+' 연결 · '+MailLedger.vendor(r,sale)+' · '+(r.siteName||'본사')+' · '+(sale?r.status:r.paymentStatus):'연결 장부 확인 필요';
                }else{
                if(x.status==='checked'&&x.total>0)btn('장부 연결',()=>MailLedger.open(box,x));
                Object.keys(options).filter(k=>k!==x.status).forEach(k=>btn(options[k]+'로 변경',async()=>{if(k==='checked'&&x.imageHash&&x.total==null)return alert('합계 금액을 먼저 확인하세요.');await FB.updateDoc(ref,{status:k});}));
                }
            }else if(App.isAdminUser())btn('삭제',async()=>{
                if(!confirm('공용 양식을 삭제하시겠습니까?'))return;
                try{await FB.deleteObject(file);}catch(e){if(e.code!=='storage/object-not-found')throw e;}
                await FB.deleteDoc(ref);if(this.valid(box))this.reload();
            });
            list.appendChild(item);
        });
    },
    digest:async function(bytes){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),n=>n.toString(16).padStart(2,'0')).join('');},
    add:async function(btn){
        var input=document.getElementById('formFile'),file=input.files[0],box=document.getElementById('library');
        if(!this.valid(box)||!App.isAdminUser()||box.dataset.kind!=='templates')return;
        if(!file||!file.size||file.size>20971520||file.name.length>160||!/\.(pdf|docx?|hwpx?|xlsx?|pptx)$/i.test(file.name))return alert('서식 파일과 크기를 확인하세요.');
        btn.disabled=true;
        try{
            var bytes=await file.arrayBuffer(),id=await this.digest(bytes),ref=FB.doc(box.path,id),path=FB.storageRef(box.path+'/'+id);
            if((await FB.getDoc(ref)).exists())return alert('같은 내용의 양식이 등록되어 있습니다.');
            if(!this.valid(box))return;
            var category=document.getElementById('formKind').value;
            try{await FB.uploadBytes(path,new Uint8Array(bytes),{contentType:'application/octet-stream'});}
            catch(e){if(await this.digest(await FB.getBytes(path,20971520))!==id)throw e;}
            await FB.setDoc(ref,{category,name:file.name,size:file.size,sender:'',status:'pending',at:FB.serverTimestamp(),date:new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Seoul'})});
            input.value='';if(this.valid(box))this.reload();
        }catch(e){alert('등록하지 못했습니다. 관리자 권한과 연결 상태를 확인하세요.');}
        finally{btn.disabled=false;}
    }
};
