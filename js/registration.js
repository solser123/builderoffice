// 일회용 초대권은 URL fragment로 전달한다. 명부의 읽기 권한은 필요하지 않다.
var Registration = {
    issue: async function(){
        if(!App.isAdminUser()||!window.FB||!App.currentUser.companyId)return App.showToast('회사 관리자 로그인이 필요합니다.','error');
        var company=App.currentUser.companyId;
        var id='qr_'+Array.from(crypto.getRandomValues(new Uint8Array(24)),v=>v.toString(16).padStart(2,'0')).join('');
        StaffFiles.cleanup(company).catch(()=>App.showToast('만료된 QR 자료 정리가 필요합니다.','error'));
        var until=Date.now()+1800000;
        var allowId=confirm('주민등록번호를 수집할 구체적인 법령 근거와 신고 목적을 확인하셨나요?\n확인하면 선택 입력란을 포함합니다. 취소하면 주민번호 없이 QR을 발급합니다.');

        var secret=this.encode(crypto.getRandomValues(new Uint8Array(32)));
        try{
            var url=location.origin+location.pathname+'?register=1#'+company+'/'+id+'/'+secret+'/'+(allowId?'1':'0');
            var qr=qrcode(0,'M');
            qr.addData(url);qr.make();
            await StaffFiles.reserve(company,id,secret,until);
            if(!App.isAdminUser()||App.currentUser.companyId!==company)return;
            App.showModal('<div class="modal-body bo-sheet" style="text-align:center"><h3>직원 한 명 등록</h3>로그인 없이 작성할 수 있습니다. 해당 직원에게만 보여 주세요.<div>'+qr.createSvgTag({scalable:true,margin:16,cellSize:4})+'</div><p>'+new Date(until).toLocaleTimeString('ko-KR')+'까지 1회 사용 · 창을 닫아도 유효합니다.</p><div class="bo-row"><button id="qrCopy" class="btn btn-secondary">링크 복사</button><button id="qrCancel" class="btn btn-secondary">발급 취소</button><button class="btn btn-primary" onclick="App.closeModal()">닫기</button></div></div>');
            document.getElementById('qrCopy').onclick=async function(){
                try{await navigator.clipboard.writeText(url);this.textContent='복사 완료';}catch(e){this.textContent='QR을 스캔하세요';}
            };
            document.getElementById('qrCancel').onclick=async function(){
                try{await StaffFiles.cancel(company,id);App.closeModal();}catch(e){this.textContent='취소 실패 · 다시 시도';}
            };
        }catch(e){App.showToast('QR 발급 실패 · 회사 권한과 연결 상태를 확인하세요.','error');}
    },
    encode:function(bytes){return btoa(String.fromCharCode.apply(null,new Uint8Array(bytes))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');},
    decode:function(s){return Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));},
    seal:async function(secret,context,info){
        var key=await crypto.subtle.importKey('raw',this.decode(secret),'AES-GCM',false,['encrypt']);
        var iv=crypto.getRandomValues(new Uint8Array(12)),enc=new TextEncoder();
        var encrypted=await crypto.subtle.encrypt({name:'AES-GCM',iv:iv,additionalData:enc.encode(context)},key,enc.encode(JSON.stringify(info)));
        return this.encode(iv)+'.'+this.encode(encrypted);
    },
    unseal:async function(secret,context,packed){
        var key=await crypto.subtle.importKey('raw',this.decode(secret),'AES-GCM',false,['decrypt']);
        var parts=packed.split('.');
        var bytes=await crypto.subtle.decrypt({name:'AES-GCM',iv:this.decode(parts[0]),additionalData:new TextEncoder().encode(context)},key,this.decode(parts[1]));
        return JSON.parse(new TextDecoder().decode(bytes));
    },
    privateForm:function(allowId){
        return '<fieldset class="staff-extra"><legend>급여 정보 · 선택 입력</legend>'+
            '<label>일 단가 (원)<input id="personWage" inputmode="numeric" maxlength="10" placeholder="예) 200000"></label><small>담당자 확인 후 급여에 적용됩니다.</small>'+
            '<label>은행명<input id="personBank" list="qrBanks" maxlength="30" placeholder="선택 또는 직접 입력"></label><datalist id="qrBanks">'+Store.BANKS.map(x=>'<option value="'+x+'"></option>').join('')+'</datalist>'+
            '<label>계좌번호<input id="personAccount" inputmode="numeric" autocomplete="off" maxlength="26" placeholder="숫자 또는 하이픈"></label>'+
            (allowId?'<label>주민등록번호<input id="personResidentId" type="password" autocomplete="off" inputmode="numeric" maxlength="14" placeholder="법정 신고에 필요한 경우만 입력"></label><label class="staff-consent"><input type="checkbox" onchange="document.getElementById(\'personResidentId\').type=this.checked?\'text\':\'password\'"> 번호 확인</label>':'')+
            '</fieldset><fieldset class="staff-extra"><legend>혈액형 · 선택 입력</legend><label>혈액형<select id="personBlood"><option value="">미입력</option>'+
            ['A','B','O','AB'].flatMap(g=>[g,g+' Rh+',g+' Rh-']).map(g=>'<option>'+g+'</option>').join('')+'</select></label>'+
            '<label class="staff-consent"><input id="bloodAgree" type="checkbox"> 현장 비상 연락 시 참고할 혈액형을 재직 중 보관하는 데 동의합니다. 동의하지 않아도 등록할 수 있습니다.</label></fieldset>';
    },
    collect:function(val){
        var bank=val('Bank'),account=val('Account').replace(/[- ]/g,''),wage=val('Wage');
        var blood=val('Blood'),rid=val('ResidentId').replace(/-/g,'');
        if(wage&&(!/^(?:\d{1,8}|\d{1,3}(?:,\d{3}){1,2})$/.test(wage)||Number(wage.replace(/,/g,''))<=0))throw Error('일 단가는 원 단위 양수로 입력하세요.');
        if((bank||account)&&(!/^[가-힣A-Za-z0-9 ().·-]{1,30}$/.test(bank)||!/^\d{6,20}$/.test(account)))throw Error('은행명과 계좌번호를 함께 확인하세요.');
        if(rid){
            if(!/^\d{13}$/.test(rid))throw Error('주민등록번호 13자리를 확인하세요.');
            var y=([1,2,5,6].includes(+rid[6])?1900:[9,0].includes(+rid[6])?1800:2000)+Number(rid.slice(0,2));
            var m=Number(rid.slice(2,4)),d=Number(rid.slice(4,6));
            if(!m||m>12||!d||d>new Date(y,m,0).getDate()||new Date(y,m-1,d)>new Date())throw Error('주민등록번호 앞자리의 생년월일을 확인하세요.');
        }
        if(blood&&!document.getElementById('bloodAgree').checked)throw Error('혈액형 수집에 별도로 동의하거나 미입력을 선택하세요.');
        return {bank:bank,account:account,resident:rid,wage:wage?Number(wage.replace(/,/g,'')):null,blood:blood,bloodConsent:blood?new Date().toISOString():null};
    },
    view:async function(button,id){
        if(!App.isAdminUser())return;
        var company=App.currentUser.companyId,person=Store.getPerson(id);
        if(!person?.qrEnvelope)return;
        button.disabled=true;
        try{
            var snap=await FB.getDoc(FB.doc('staffInvites/'+company+'/keys',id));
            var info=await this.unseal(snap.data().secret,company+'/'+id,person.qrEnvelope);
            if(!button.isConnected||!App.isAdminUser()||App.currentUser.companyId!==company)return;
            var box=button.parentElement;
            box.replaceChildren();
            function line(label,value){
                var row=document.createElement('div');row.textContent=label+'　'+(value||'미입력');box.appendChild(row);
            }
            line('제출 단가',info.wage?Number(info.wage).toLocaleString()+'원':'');
            line('혈액형',info.bloodConsent?info.blood:'');
            line('은행',info.bank);
            line('계좌번호',info.account);
            line('주민등록번호',info.resident);
            if(Number.isSafeInteger(info.wage)&&info.wage>0&&info.wage!==person.dailyWage){
                var apply=document.createElement('button');
                apply.className='btn btn-secondary';apply.textContent='제출 단가를 급여에 적용';
                apply.onclick=function(){
                    if(App.isAdminUser()&&App.currentUser.companyId===company&&confirm('제출된 일 단가를 확인하셨나요? 기존 급여 계산에도 영향을 줍니다.')){
                        Store.updatePerson(id,{dailyWage:info.wage});App.closeModal();App.refreshPage();
                    }
                };
                box.appendChild(apply);
            }
            if(info.files)StaffFiles.controls(box,company,id,snap.data().secret,info.files);
            var hide=document.createElement('button');hide.textContent='다시 가리기';hide.className='btn btn-secondary';
            hide.onclick=function(){box.replaceChildren(button);};box.appendChild(hide);
            setTimeout(function(){if(hide.isConnected)hide.click();},30000);
        }catch(e){button.textContent='제출 정보 확인 실패 · 다시 시도';}
        finally{button.disabled=false;}
    },
    upload:function(keep){
        var save=keep===undefined?App.isAdminUser():!!keep;
        return '<div class="bo-sheet"><label>사진·PDF 여러 장 선택<input id="personFiles" data-save="'+(save?'yes':'no')+'" type="file" multiple accept="image/*,.pdf" onchange="Registration.fill(this)"></label><small>같은 사람의 자료만 선택하세요. 최대 8개 · 파일당 25MB · 합계 40MB. '+(save?'선택한 원본은 전송 시 암호화해 직원별로 보관합니다. 대표·관리자만 열람합니다.':'입력에만 사용하고 원본은 저장하지 않습니다.')+'</small><div class="staff-list"></div><p role="status"></p></div>';
    },
    parse:function(raw){
        var t=raw.normalize('NFC').replace(/[\t ]+/g,' ');
        var labels=t.match(/(?:성\s*명|이\s*름|근로자명)\s*[:：]?\s*[가-힣a-zA-Z]/g)||[];
        var numbers=t.match(/01[016789][ .-]?\d{3,4}[ .-]?\d{4}/g)||[];
        if(labels.length>1||numbers.length>1)throw Error('multiple');
        t=t.replace(/((?:성\s*명|이\s*름|근로자명)\s*[:：]?\s*)([가-힣]) +([가-힣]) +([가-힣])(?=\s|$)/g,'$1$2$3$4');
        var name=t.match(/(?:성\s*명|이\s*름|근로자명)\s*[:：]?\s*([가-힣]{2,10}|[A-Za-z-]+(?: [A-Za-z-]+)?)/);
        var phone=t.match(/(?:^|[^\d])(01[016789][ .-]?\d{3,4}[ .-]?\d{4})(?!\d)/);
        var addr=t.match(/주\s*소\s*[:：]?\s*([^\r\n]{1,120})/);
        var job=Store.JOB_TYPES.find(j=>t.replace(/\s/g,'').includes(j));
        var address=addr?addr[1].split(/연락처|핸드폰|전화|휴대|계좌|주민|은행|직종|성명|생년/)[0].trim():'';
        return {Name:name?name[1]:'',Phone:phone?phone[1].replace(/\D/g,''):'',
            Address:/^[가-힣a-zA-Z0-9 (),.-]{1,120}$/.test(address)&&!/\d{6,}/.test(address)?address:'',JobType:job||''};
    },
    fill:async function(input){
        var files=Array.from(input.files);if(!files.length)return;
        var msg=input.closest('.bo-sheet').querySelector('p');
        var keys=['Name','Phone','Address','JobType'];
        var pending=input.pending||[];
        files=files.filter((f,i)=>!pending.concat(files.slice(0,i)).some(g=>g.name===f.name&&g.size===f.size&&g.lastModified===f.lastModified));
        if(!files.length||!StaffFiles.valid(pending.concat(files))){msg.textContent='중복 파일, 형식 또는 용량 제한을 확인하세요.';input.value='';return;}
        var fields=keys.map(k=>document.getElementById('person'+k));
        var submit=document.getElementById('qrSend')||document.querySelector('button[onclick="Personnel.savePerson()"]');
        var check=document.getElementById('qrCheck');
        if(check)check.checked=false;
        if(submit)submit.disabled=true;
        input.disabled=true;StaffFiles.list(input);
        var found={},conflicts=new Set(),failed=0,count=0;
        try{
            for(var i=0;i<files.length;i++){
                var file=files[i];
                if(!input.isConnected)return;
                msg.textContent=(i+1)+' / '+files.length+' 판독 중…';
                try{
                    if(file.size>25*1024*1024||!(file.type.startsWith('image/')||/\.pdf$/i.test(file.name)))throw Error();
                    var raw=await TimeSheet.extract(file,TimeSheet.session,true);
                    var row=typeof raw==='string'?this.parse(raw):raw;
                    keys.forEach(k=>{
                        if(!row[k])return;
                        if(found[k]&&found[k]!==row[k])conflicts.add(k);
                        else found[k]=row[k];
                    });
                }catch(e){if(e.message==='multiple')throw e;failed++;}
            }
            if(!input.isConnected)return;
            ['Name','Phone'].forEach((k,i)=>{
                var prev=fields[i].value.trim().replace(/[- ]/g,'');
                if(found[k]&&prev&&prev!==found[k].replace(/[- ]/g,''))conflicts.add(k);
            });
            if(conflicts.has('Name')||conflicts.has('Phone'))throw Error('multiple');
            fields.forEach(function(el,i){
                var k=keys[i];
                if(!el.value&&found[k]&&!conflicts.has(k)){el.value=found[k];count++;}
            });
            if(input.dataset.save==="yes")input.pending=pending.concat(files);
            msg.textContent=files.length+'개 중 '+(files.length-failed)+'개 판독 · '+count+'개 항목 입력. '+
                (failed?failed+'개 파일을 읽지 못했습니다. ':'')+(conflicts.size?'서로 다른 값은 제외했습니다. ':'')+'원본과 대조하세요.';
        }catch(e){msg.textContent='이름이나 연락처가 서로 달라 입력하지 않았습니다. 한 사람의 자료인지 확인하세요.';}
        finally{input.disabled=false;input.value='';StaffFiles.list(input);if(submit)submit.disabled=false;}
    },
    start:function(){
        var root=document.createElement('main');
        root.className='qr-entry';root.style.cssText='position:relative;margin:24px auto;max-width:540px;padding:12px';
        document.body.replaceChildren(root);
        var parts=location.hash.slice(1).split('/');
        if((parts.length!==2&&(parts.length!==4||!/^[A-Za-z0-9_-]{43}$/.test(parts[2])||!/^([01])$/.test(parts[3])))||!/^[a-zA-Z0-9_-]{1,100}$/.test(parts[0])||!/^qr_[a-f0-9]{48}$/.test(parts[1])){
            root.textContent='담당자에게 새 직원 등록 QR을 요청하세요.';return;
        }
        root.innerHTML='<form class="bo-sheet" autocomplete="off"><h2>빌더오피스 직원 등록</h2>'+this.upload(!!parts[2])+
            '<label>이름<input id="personName" required maxlength="40"></label><label>직종<select id="personJobType" required onchange="this.dataset.edited=1"><option value="">선택하세요</option>'+Store.JOB_TYPES.map(j=>'<option>'+j+'</option>').join('')+'</select></label>'+
            '<label>휴대전화<input type="tel" required id="personPhone" maxlength="15"></label><label>주소 (선택)<input id="personAddress" maxlength="120"></label>'+
            (parts[2]?this.privateForm(parts[3]==='1'):'')+
            '<p>QR을 발급한 회사의 직원 명부에 등록됩니다. 이름과 직종은 회사 구성원에게 보이고, 연락처·주소와 추가 제출 정보는 대표·관리자만 확인합니다. 급여 지급과 법정 신고에 필요한 내용만 입력하세요.</p><label style="display:block"><input id="qrCheck" type="checkbox" required> 등록할 회사와 입력 내용을 확인했습니다.</label><p role="status" id="qrMsg"></p><button id="qrSend" class="btn btn-primary">등록 정보 전송</button></form>';
        root.querySelector('form').onsubmit=function(e){e.preventDefault();Registration.send(root,parts[0],parts[1],parts[2]);};
    },
    send:async function(root,company,id,secret){
        var msg=document.getElementById('qrMsg'),button=document.getElementById('qrSend');
        if(button.disabled)return;
        var val=k=>document.getElementById('person'+k)?.value.trim()||'';
        var name=val('Name'),phone=val('Phone').replace(/[- ]/g,''),address=val('Address');
        if(!/^[가-힣a-zA-Z][가-힣a-zA-Z ·-]{0,39}$/.test(name)||!/^01[016789]\d{7,8}$/.test(phone)||!/^[가-힣a-zA-Z0-9 (),.-]{0,120}$/.test(address)){
            msg.textContent='성명, 휴대전화 번호, 주소에 잘못된 문자나 숫자가 있는지 확인하세요.';return;
        }
        var info;try{if(secret)info=this.collect(val);}catch(e){msg.textContent=e.message;return;}
        if(!window.FB||!navigator.onLine){msg.textContent='인터넷 연결을 확인하고 다시 시도하세요.';return;}
        button.disabled=true;msg.textContent='전송 중입니다. 창을 닫지 마세요.';
        try{
            var input=document.getElementById('personFiles'),files=input.pending||[];
            if(files.length&&secret){
                msg.textContent='원본을 암호화해 저장하고 있습니다…';
                if(!input.uploaded){
                    input.disabled=true;StaffFiles.list(input);
                    await StaffFiles.upload(files,company,id,secret);
                    input.uploaded=true;
                }
                info.files=files.length;
            }
            var batch=FB.writeBatch(),base='companies/'+company+'/';
            batch.set(FB.doc(base+'personnel',id),{id:id,name:name,jobType:val('JobType'),status:'활성',regType:'quick',createdAt:new Date().toISOString()});
            var detail={id:id,qrPhone:phone,address:address};
            if(info&&(info.wage||info.blood||info.account||info.resident||info.files))detail.qrEnvelope=await this.seal(secret,company+'/'+id,info);
            batch.set(FB.doc(base+'personnelPrivate',id),detail);
            batch.delete(FB.doc('staffInvites/'+company+'/tickets',id));
            await batch.commit();
            root.innerHTML='<section class="bo-sheet"><h2>직원 등록 완료</h2>명부에 등록했습니다. 창을 닫으셔도 됩니다.</section>';
            history.replaceState(null,'',location.pathname+'?register=1');
        }catch(e){
            button.disabled=false;
            if(input&&!input.uploaded){input.disabled=false;StaffFiles.list(input);}
            msg.textContent=e.code==='permission-denied'?'사용했거나 만료된 QR입니다. 담당자에게 확인하세요.':'전송을 확인하지 못했습니다. 연결 상태를 확인하세요.';
        }
    }
};
