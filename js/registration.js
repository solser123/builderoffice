// 일회용 초대권은 URL fragment로 전달한다. 명부의 읽기 권한은 필요하지 않다.
var Registration = {
    issue: async function(){
        if(!App.isAdminUser()||!window.FB||!App.currentUser.companyId)return App.showToast('회사 관리자 로그인이 필요합니다.','error');
        var company=App.currentUser.companyId;
        var id='qr_'+Array.from(crypto.getRandomValues(new Uint8Array(24)),v=>v.toString(16).padStart(2,'0')).join('');
        var ref=FB.doc('staffInvites/'+company+'/tickets',id);
        var until=Date.now()+1800000;
        try{
            var url=location.origin+location.pathname+'?register=1#'+company+'/'+id;
            var qr=qrcode(0,'M');
            qr.addData(url);qr.make();
            await FB.setDoc(ref,{expires:FB.Timestamp.fromMillis(until)});
            if(!App.isAdminUser()||App.currentUser.companyId!==company)return;
            App.showModal('<div class="modal-body bo-sheet" style="text-align:center"><h3>직원 한 명 등록</h3>로그인 없이 작성할 수 있습니다. 해당 직원에게만 보여 주세요.<div>'+qr.createSvgTag({scalable:true,margin:16,cellSize:4})+'</div><p>'+new Date(until).toLocaleTimeString('ko-KR')+'까지 1회 사용 · 창을 닫아도 유효합니다.</p><div class="bo-row"><button id="qrCopy" class="btn btn-secondary">링크 복사</button><button id="qrCancel" class="btn btn-secondary">발급 취소</button><button class="btn btn-primary" onclick="App.closeModal()">닫기</button></div></div>');
            document.getElementById('qrCopy').onclick=async function(){
                try{await navigator.clipboard.writeText(url);this.textContent='복사 완료';}catch(e){this.textContent='QR을 스캔하세요';}
            };
            document.getElementById('qrCancel').onclick=async function(){
                try{await FB.deleteDoc(ref);App.closeModal();}catch(e){this.textContent='취소 실패 · 다시 시도';}
            };
        }catch(e){App.showToast('QR 발급 실패 · 회사 권한과 연결 상태를 확인하세요.','error');}
    },
    upload:function(){
        return '<div class="bo-sheet"><label>사진 또는 PDF로 기본 정보 채우기<input type="file" accept="image/*,.pdf" onchange="Registration.fill(this)"></label><small>파일은 이 기기에서만 읽습니다. 이름·전화번호·주소·직종을 확인하고 수정하세요.</small><p role="status"></p></div>';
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
        var file=input.files[0];if(!file)return;
        var msg=input.closest('.bo-sheet').querySelector('p');
        var fields=['Name','Phone','Address','JobType'].map(k=>[k,document.getElementById('person'+k)]);
        var prev=fields.map(a=>a[1].value);
        var submit=document.getElementById('qrSend');
        if(submit){submit.disabled=true;document.querySelector('.qr-entry input[type=checkbox]').checked=false;}
        input.disabled=true;msg.textContent='문서를 읽고 있습니다…';
        try{
            if(file.size>25*1024*1024||!(file.type.startsWith('image/')||/\.pdf$/i.test(file.name)))throw Error();
            var extracted=await TimeSheet.extract(file,TimeSheet.session,true);
            var values=typeof extracted==="string"?this.parse(extracted):extracted,count=0;
            if(!input.isConnected)return;
            fields.forEach(function(pair,i){
                var key=pair[0],el=pair[1];
                if(values[key]&&el.value===prev[i]&&(!el.value||key==='JobType'&&!el.dataset.edited)){
                    el.value=values[key];count++;
                }
            });
            msg.textContent=(count?count+'개 항목을 채웠습니다. 원본과 대조하세요.':'새로 채울 항목이 없습니다.')+(!values.Phone?' 휴대전화 번호를 직접 확인해 주세요.':'');
        }catch(e){msg.textContent=e.message==='multiple'?'여러 명의 정보가 섞일 수 있습니다. 한 사람의 자료만 선택하세요.':'판독 실패 · 25MB 이하 사진이나 PDF를 사용하거나 직접 입력하세요.';}
        finally{input.disabled=false;input.value='';if(submit)submit.disabled=false;}
    },
    start:function(){
        var root=document.createElement('main');
        root.className='qr-entry';root.style.cssText='position:relative;margin:24px auto;max-width:540px;padding:12px';
        document.body.replaceChildren(root);
        var parts=location.hash.slice(1).split('/');
        if(parts.length!==2||!/^[a-zA-Z0-9_-]{1,100}$/.test(parts[0])||!/^qr_[a-f0-9]{48}$/.test(parts[1])){
            root.textContent='담당자에게 새 직원 등록 QR을 요청하세요.';return;
        }
        root.innerHTML='<form class="bo-sheet" autocomplete="off"><h2>빌더오피스 직원 등록</h2>'+this.upload()+
            '<label>이름<input id="personName" required maxlength="40"></label><label>직종<select id="personJobType" required onchange="this.dataset.edited=1"><option value="">선택하세요</option>'+Store.JOB_TYPES.map(j=>'<option>'+j+'</option>').join('')+'</select></label>'+
            '<label>휴대전화<input type="tel" required id="personPhone" maxlength="15"></label><label>주소 (선택)<input id="personAddress" maxlength="120"></label><p>QR을 발급한 회사의 직원 명부에 등록됩니다. 이름과 직종은 회사 구성원에게 보이고, 연락처와 주소는 대표·관리자만 확인합니다. 주민번호나 계좌는 입력하지 마세요.</p><label style="display:block"><input type="checkbox" required> 등록할 회사와 입력 내용을 확인했습니다.</label><p role="status" id="qrMsg"></p><button id="qrSend" class="btn btn-primary">등록 정보 전송</button></form>';
        root.querySelector('form').onsubmit=function(e){e.preventDefault();Registration.send(root,parts[0],parts[1]);};
    },
    send:async function(root,company,id){
        var msg=document.getElementById('qrMsg'),button=document.getElementById('qrSend');
        if(button.disabled)return;
        var val=k=>document.getElementById('person'+k).value.trim();
        var name=val('Name'),phone=val('Phone').replace(/[- ]/g,''),address=val('Address');
        if(!/^[가-힣a-zA-Z][가-힣a-zA-Z ·-]{0,39}$/.test(name)||!/^01[016789]\d{7,8}$/.test(phone)||!/^[가-힣a-zA-Z0-9 (),.-]{0,120}$/.test(address)){
            msg.textContent='성명, 휴대전화 번호, 주소에 잘못된 문자나 숫자가 있는지 확인하세요.';return;
        }
        if(!window.FB||!navigator.onLine){msg.textContent='인터넷 연결을 확인하고 다시 시도하세요.';return;}
        button.disabled=true;msg.textContent='전송 중입니다. 창을 닫지 마세요.';
        try{
            var batch=FB.writeBatch(),base='companies/'+company+'/';
            batch.set(FB.doc(base+'personnel',id),{id:id,name:name,jobType:val('JobType'),status:'활성',regType:'quick',createdAt:new Date().toISOString()});
            batch.set(FB.doc(base+'personnelPrivate',id),{id:id,qrPhone:phone,address:address});
            batch.delete(FB.doc('staffInvites/'+company+'/tickets',id));
            await batch.commit();
            root.innerHTML='<section class="bo-sheet"><h2>직원 등록 완료</h2>명부에 등록했습니다. 창을 닫으셔도 됩니다.</section>';
            history.replaceState(null,'',location.pathname+'?register=1');
        }catch(e){
            button.disabled=false;
            msg.textContent=e.code==='permission-denied'?'사용했거나 만료된 QR입니다. 담당자에게 확인하세요.':'전송을 확인하지 못했습니다. 연결 상태를 확인하세요.';
        }
    }
};
