var TimeSheet = {
    session:null,
    reset:function(){this.session=null;},
    date:function(value){
        var s=String(value).trim().replace(/\s/g,'').replace(/[년월./]/g,'-').replace(/[일-]$/,'');
        var y=this.session.year,m=this.session.month,d;
        if(/^\d{5}$/.test(s)){
            return new Date((Number(s)-25569)*86400000).toISOString().slice(0,10);
        }
        if(/^\d{8}$/.test(s))s=s.slice(0,4)+'-'+s.slice(4,6)+'-'+s.slice(6);
        var a=s.match(/^(?:(?:(\d{4})-)?(\d{1,2})-)?(\d{1,2})$/);
        if(!a)return '';
        y=Number(a[1]||y);m=Number(a[2]||m);d=Number(a[3]);
        if(m<1||m>12||d<1||d>new Date(y,m,0).getDate())return '';
        return y+'-'+String(m).padStart(2,'0')+'-'+String(d).padStart(2,'0');
    },
    parse:function(rows){
        var out=[],header=null,self=this;
        rows.forEach(function(row){
            var r=row.map(v=>String(v??'').trim()),h=r.map(v=>v.replace(/\s/g,''));
            var ni=h.findIndex(x=>/^(성명|이름|근로자명|작업자|직원명|사원명)$/.test(x));
            if(ni>=0){
                header={n:ni,d:h.findIndex(x=>/^(일자|날짜|근무일자?|작업일자?|출역일자?|일시)$/.test(x)),u:h.findIndex(x=>/^(공수|근무공수|작업공수)$/.test(x)),days:h.map(v=>self.date(v))};
                return;
            }
            if(!header){
                var ym=r.join(' ').match(/(\d{4})년\s*(\d{1,2})월/);
                if(ym&&(+ym[1]!==self.session.year||+ym[2]!==self.session.month))throw Error('파일의 작업월을 확인하세요.');
            }
            function add(date,name,unit){
                if(!name||/^(계|합계|총계|소계)$/.test(name))return;
                out.push([date||'날짜확인',name,unit||''].join('\t'));
            }
            if(header){
                if(header.d>=0)add(self.date(r[header.d]),r[header.n],r[header.u]);
                else header.days.forEach(function(date,i){if(date&&r[i]&&Number(r[i])!==0)add(date,r[header.n],r[i]);});
            }else if(self.date(r[0])&&r[1])add(self.date(r[0]),r[1],r[2]);
            else if(self.date(r[1])&&r[0])add(self.date(r[1]),r[0],r[2]);
        });
        return out.join('\n');
    },
    lines:function(text){
        return text.split(/\r?\n/).map(s=>s.trim().replace(/(\d)년\s*/g,'$1-').replace(/(\d)월\s*/g,'$1-').replace(/(\d)일/g,'$1').split(/[\s,]+/));
    },
    review:function(text){
        var self=this,people=Store.getPersonnel(),seen=new Map(),data=Store.getSiteGongsuData();
        var rows=this.lines(text).filter(r=>r[0]).map(function(r){
            var date=self.date(r[0]),name=r[1]||'',v=Number(r[2]);
            var matches=people.filter(p=>p.name.trim()===name);
            var key=(matches[0]||{}).id+'__'+self.session.site+'__'+date;
            seen.set(key,(seen.get(key)||0)+1);
            var message=!date||!date.startsWith(self.session.prefix)?'날짜 확인':
                matches.length!==1||matches[0].status!=='활성'?'이름·재직 확인':
                data[key]!=null?'기존 기록':r.length!==3||!/^\d+(\.\d+)?$/.test(r[2])||!(v>0&&v<=5)?'공수 확인':'';
            return {date:date,name:name,v:v,key:key,message:message};
        });
        rows.forEach(r=>{if(!r.message&&seen.get(r.key)>1)r.message='파일 내 중복';});
        return rows;
    },
    open:function(){
        if(!App.isAdminUser())return;
        var site=Store.getSites().find(s=>s.id===Personnel.gongsuSiteId);
        if(!site)return;
        var y=+Personnel.gongsuYear,m=+Personnel.gongsuMonth;
        this.session={year:y,month:m,prefix:y+'-'+String(m).padStart(2,'0')+'-',site:site.id,user:App.currentUser};
        App.showModal('<div class="modal-body"><section class="bo-sheet"><h3>공수 가져오기 · '+Store.escapeHtml(site.name)+' · '+y+'년 '+m+'월</h3><input id="tsFile" type="file" accept=".xlsx,.xls,.csv,.tsv,.txt,.pdf,image/*" onchange="TimeSheet.load(this)"><p id="tsStatus">엑셀·CSV·PDF·사진·텍스트를 선택하거나 아래에 붙여 넣으세요.</p>한 줄에 날짜 이름 공수 순서로 입력하세요. 일자만 있으면 선택한 월을 적용합니다. 원본과 대조 후 저장하세요.<textarea id="tsText" placeholder="2026-12-01 홍길동 1" oninput="TimeSheet.preview()"></textarea><div id="tsPreview" style="max-height:210px;overflow:auto;white-space:pre-wrap"></div><button class="btn btn-primary" disabled id="tsSave" onclick="TimeSheet.save()">검토 대기</button> <button class="btn btn-secondary" onclick="App.closeModal()">닫기</button></section></div>');
    },
    preview:function(){
        var rows=this.review(document.getElementById('tsText').value),b=document.getElementById('tsSave');
        var ok=rows.filter(r=>!r.message);
        document.getElementById('tsPreview').textContent=rows.map((r,i)=>(i+1)+'. '+r.date+' '+r.name+' '+(r.message||r.v+'공수')).join('\n');
        b.disabled=!ok.length;b.textContent=ok.length+'건 저장 · '+(rows.length-ok.length)+'건 제외';
        this.session.checked=JSON.stringify(ok);
        return ok;
    },
    save:function(){
        var s=this.session;
        if(!s||s.user!==App.currentUser||!App.isAdminUser()||!Store.getSites().some(x=>x.id===s.site))return;
        var checked=s.checked,ok=this.preview();
        if(checked!==s.checked)return alert('명단 또는 기록이 변경됐습니다. 다시 확인하세요.');
        if(!ok.length||!confirm(ok.length+'건을 해당 현장에 저장할까요? 제외된 행은 저장되지 않습니다.'))return;
        var data=Store.getSiteGongsuData();
        ok.forEach(r=>{if(data[r.key]==null)data[r.key]=r.v;});
        Store._saveSiteGongsuData(data);App.closeModal();App.refreshPage();
    },
    script:function(name){
        return new Promise(function(resolve,reject){
            var tag=document.createElement('script');
            tag.src='js/import-lib/'+name;tag.onload=resolve;tag.onerror=reject;document.head.appendChild(tag);
        });
    },
    read:function(file){return file.arrayBuffer().then(b=>new Uint8Array(b));},
    extract:async function(file,session,plainText){
        var base=new URL('js/import-lib/',document.baseURI).href,worker=null,self=this;
        async function scan(image){
            if(!window.Tesseract)await self.script('tesseract.min.js');
            if(!worker)worker=await Tesseract.createWorker('kor',1,{workerPath:base+'worker.min.js',corePath:base+'tesseract-core-lstm.wasm.js',langPath:base.slice(0,-1),workerBlobURL:false});
            var text=(await worker.recognize(image)).data.text;
            // 직원 등록 사진에서만 누락된 항목을 확대 판독한다. 기존 판독값은 덮어쓰지 않는다.
            if(plainText && image instanceof File && typeof createImageBitmap==='function'){
                var fields=Registration.parse(text);
                if(!fields.Name||!fields.JobType||!fields.Phone||!fields.Address){
                    var bitmap;
                    try{
                        bitmap=await createImageBitmap(image);
                        if(bitmap.width*bitmap.height<=4000000){
                            var canvas=document.createElement('canvas');
                            canvas.width=Math.round(bitmap.width*1.5);
                            canvas.height=Math.round(bitmap.height*1.5);
                            canvas.getContext('2d').drawImage(bitmap,0,0,canvas.width,canvas.height);
                            var second=Registration.parse((await worker.recognize(canvas)).data.text);
                            if(fields.Name&&second.Name&&fields.Name!==second.Name)return fields;
                            if(fields.Phone&&second.Phone&&fields.Phone!==second.Phone)return fields;
                            Object.keys(fields).forEach(k=>{if(!fields[k])fields[k]=second[k];});
                        }
                    }catch(e){if(e.message==='multiple')throw e;}
                    finally{if(bitmap)bitmap.close();}
                }
                return fields;
            }
            return text;
        }
        var raw='',pdf;
        try{
            if(file.type.startsWith('image/'))raw=await scan(file);
            else if(/\.pdf$/i.test(file.name)){
                var lib=await import('./import-lib/pdf.min.mjs');
                lib.GlobalWorkerOptions.workerSrc=base+'pdf.worker.min.mjs';
                pdf=await lib.getDocument({data:await this.read(file),isEvalSupported:false}).promise;
                for(var i=1;i<=pdf.numPages&&session===this.session;i++){
                    var page=await pdf.getPage(i),lines=[];
                    (await page.getTextContent()).items.forEach(function(t){
                        if(!t.str.trim())return;
                        var y=t.transform[5],line=lines.find(l=>Math.abs(l.y-y)<3);
                        if(!line){line={y:y,items:[]};lines.push(line);}
                        line.items.push(t);
                    });
                    if(lines.length)raw+=lines.sort((a,b)=>b.y-a.y).map(l=>l.items.sort((a,b)=>a.transform[4]-b.transform[4]).map(t=>t.str).join(' ')).join('\n')+'\n';
                    else{
                        var canvas=document.createElement('canvas'),viewport=page.getViewport({scale:2});
                        canvas.width=viewport.width;canvas.height=viewport.height;
                        await page.render({canvasContext:canvas.getContext('2d'),viewport:viewport}).promise;
                        raw+=await scan(canvas)+'\n';
                    }
                }
            }else{
                var data=await this.read(file);
                if(/\.(txt|csv|tsv)$/i.test(file.name)){
                    try{raw=new TextDecoder('utf-8',{fatal:true}).decode(data);}
                    catch(e){raw=new TextDecoder('euc-kr').decode(data);}
                    data=raw;
                }
                if(!/\.txt$/i.test(file.name)){
                    if(!window.XLSX)await this.script('xlsx.full.min.js');
                    var book=XLSX.read(data,{type:raw?'string':'array',raw:true});
                    var parsed=book.SheetNames.map(n=>self.parse(XLSX.utils.sheet_to_json(book.Sheets[n],{header:1,defval:'',blankrows:false}))).filter(Boolean);
                    if(parsed.length)return parsed.join('\n');
                    if(!raw)throw Error('열 제목을 확인하세요. 날짜, 성명, 공수 순으로 붙여 넣을 수도 있습니다.');
                }
            }
            if(plainText)return raw;
            return this.lines(raw).map(function(r){return self.date(r[1])&&!self.date(r[0])?[r[1],r[0]].concat(r.slice(2)).join(' '):r.join(' ');}).join('\n');
        }finally{if(worker)await worker.terminate();if(pdf)await pdf.destroy();}
    },
    load:async function(input){
        var file=input.files[0],s=this.session;
        if(!file||!s)return;
        var box=document.getElementById('tsText'),msg=document.getElementById('tsStatus');
        box.value='';this.preview();input.disabled=box.disabled=true;msg.textContent='기기에서 파일을 읽고 있습니다…';
        try{
            if(file.size>25*1024*1024)throw Error('25MB 이하로 나눠 주세요.');
            var value=await this.extract(file,s);
            if(this.session!==s)return;
            box.value=value;this.preview();msg.textContent='인식한 날짜·이름·공수를 원본과 대조하세요. 누락된 줄은 직접 추가하세요.';
        }catch(e){msg.textContent=/^(열 제목|파일의|25MB)/.test(e.message)?e.message:'인식에 실패했습니다. 아래에 직접 붙여 넣어 주세요.';}
        finally{box.disabled=input.disabled=false;input.value='';}
    }
};
