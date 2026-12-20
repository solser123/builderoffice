// 파일 이름과 내용을 하나의 암호화된 묶음으로 저장한다. 공개 다운로드 URL은 만들지 않는다.
var StaffFiles={
    ref:function(c,id){return FB.storageRef('staffOriginals/'+c+'/'+id+'/files.bin');},
    keyRef:function(c,id){return FB.doc('staffInvites/'+c+'/keys',id);},
    ticket:function(c,id){return FB.doc('staffInvites/'+c+'/tickets',id);},
    reserve:async function(c,id,secret,until){
        var b=FB.writeBatch();
        b.set(this.ticket(c,id),{expires:FB.Timestamp.fromMillis(until)});
        b.set(this.keyRef(c,id),{secret:secret});
        await b.commit();
    },
    remove:function(input,i){
        input.pending.splice(i,1);this.list(input);
        input.closest('.bo-sheet').querySelector('p').textContent='첨부에서 제외했습니다. 입력된 내용도 확인하세요.';
        var check=document.getElementById('qrCheck');if(check)check.checked=false;
    },
    list:function(input){
        var list=input.closest('.bo-sheet').querySelector('.staff-list');
        list.replaceChildren();
        (input.pending||[]).forEach(function(f,i){
            var btn=document.createElement('button');btn.type='button';btn.className='btn btn-secondary';
            btn.textContent=(i+1)+'. '+f.name+' × 제외';btn.disabled=input.disabled;
            btn.onclick=function(){StaffFiles.remove(input,i);};list.appendChild(btn);
        });
    },
    valid:function(files){
        return files.length<=8&&files.every(f=>f.size>0&&f.size<=25*1024*1024&&(/\.(jpe?g|png|webp|heic|heif|pdf)$/i.test(f.name)))&&
            files.reduce((s,f)=>s+f.size,0)<=40*1024*1024;
    },
    pack:async function(files,secret,context){
        if(!this.valid(files))throw Error('files');
        var header=files.map(f=>[f.name.slice(-150),f.size]);
        var blob=new Blob([JSON.stringify(header),'\n'].concat(files));
        var iv=crypto.getRandomValues(new Uint8Array(12));
        var key=await crypto.subtle.importKey('raw',Registration.decode(secret),'AES-GCM',false,['encrypt']);
        var data=await crypto.subtle.encrypt({name:'AES-GCM',iv:iv,additionalData:new TextEncoder().encode('files/'+context)},key,await blob.arrayBuffer());
        return new Blob([iv,data],{type:'application/octet-stream'});
    },
    unpack:async function(buffer,secret,context){
        var key=await crypto.subtle.importKey('raw',Registration.decode(secret),'AES-GCM',false,['decrypt']);
        var bytes=new Uint8Array(await crypto.subtle.decrypt({name:'AES-GCM',iv:buffer.slice(0,12),additionalData:new TextEncoder().encode('files/'+context)},key,buffer.slice(12)));
        var offset=bytes.indexOf(10);
        if(offset<0||offset>16384)throw Error();
        var header=JSON.parse(new TextDecoder().decode(bytes.slice(0,offset++)));
        if(!Array.isArray(header)||header.length>8)throw Error();
        var out=header.map(function(pair){
            var size=pair[1],ext=String(pair[0]).split('.').pop().toLowerCase();
            if(!Number.isSafeInteger(size)||size<1||size>25*1024*1024||!/^(jpg|jpeg|png|webp|heic|heif|pdf)$/.test(ext))throw Error();
            var start=offset;offset+=size;
            return {ext:ext,data:new Blob([bytes.subarray(start,offset)],{type:'application/octet-stream'})};
        });
        if(offset!==bytes.length)throw Error();
        return out;
    },
    upload:async function(files,c,id,secret){
        var bundle=await this.pack(files,secret,c+'/'+id);
        await FB.uploadBytes(this.ref(c,id),bundle,{contentType:'application/octet-stream',cacheControl:'private,no-store'});
    },
    controls:function(box,c,id,secret,n){
        var btn=document.createElement('button');
        btn.className='btn btn-secondary';btn.textContent='원본 '+n+'개 불러오기';
        btn.onclick=async function(){
            if(!App.isAdminUser()||App.currentUser.companyId!==c)return;
            btn.disabled=true;
            try{
                var buffer=await FB.getBytes(StaffFiles.ref(c,id),41*1024*1024);
                var files=await StaffFiles.unpack(buffer,secret,c+'/'+id);
                if(!btn.isConnected||!App.isAdminUser()||App.currentUser.companyId!==c)return;
                files.forEach(function(file,i){
                    var open=document.createElement('button');open.className='btn btn-secondary';
                    open.textContent='원본 '+(i+1)+' · '+file.ext+' 다운로드';
                    open.onclick=function(){
                        if(!App.isAdminUser()||App.currentUser.companyId!==c)return;
                        var a=document.createElement('a');a.href=URL.createObjectURL(file.data);
                        a.download='직원자료-'+(i+1)+'.'+file.ext;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000);
                    };box.appendChild(open);
                });btn.remove();
            }catch(e){btn.disabled=false;btn.textContent='원본 다시 불러오기';}
        };box.appendChild(btn);
    },
    purge:async function(c,id){
        try{await FB.deleteObject(this.ref(c,id));}catch(e){if(e.code!=='storage/object-not-found')throw e;}
        await FB.deleteDoc(this.keyRef(c,id));
    },
    cancel:async function(c,id){
        var ticket=this.ticket(c,id);
        await FB.transaction(async tx=>{var snap=await tx.get(ticket);if(!snap.exists())throw Error('used');tx.delete(ticket);});
        await this.purge(c,id);
    },
    cleanup:async function(c){
        var pending=await FB.getDocs(FB.query(FB.collection('staffInvites/'+c+'/tickets'),FB.where('expires','<',FB.Timestamp.fromMillis(Date.now()-60000))));
        for(var doc of pending.docs){
            if(!App.isAdminUser()||App.currentUser.companyId!==c)return;
            await this.cancel(c,doc.id);
        }
    },
    saveAdmin:async function(person,files){
        var c=App.currentUser.companyId;
        if(!App.isAdminUser()||!c)throw Error();
        var id='qr_'+Array.from(crypto.getRandomValues(new Uint8Array(24)),v=>v.toString(16).padStart(2,'0')).join('');
        var secret=Registration.encode(crypto.getRandomValues(new Uint8Array(32)));
        await this.reserve(c,id,secret,Date.now()+1800000);
        try{
            await this.upload(files,c,id,secret);
            var split=Store._splitPerson(person,id),b=FB.writeBatch();
            split.pub.id=id;split.pub.createdAt=new Date().toISOString();
            split.priv.qrPhone=split.pub.phone;delete split.pub.phone;
            split.priv.qrEnvelope=await Registration.seal(secret,c+'/'+id,{files:files.length});
            b.set(FB.doc('companies/'+c+'/personnel',id),split.pub);
            b.set(FB.doc('companies/'+c+'/personnelPrivate',id),split.priv);
            b.delete(this.ticket(c,id));await b.commit();
        }catch(e){await this.cancel(c,id).catch(()=>{});throw e;}
    }
};