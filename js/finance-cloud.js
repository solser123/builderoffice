// Firebase 기본 캐시에서 읽지 않고 서버 트랜잭션으로 권한과 최신 버전을 확인한다.
var FinanceCloud = {
    revision:0, busy:false, generation:0, message:'',
    reset:function(){
        this.generation++;this.revision=0;this.busy=false;this.message='';
    },
    available:function(){
        return typeof FB!=='undefined' && App.isAdminUser() && App.currentUser.companyId &&
            FB.getCurrentUser()?.uid===App.currentUser.id;
    },
    view:function(){
        if(!this.available())return '';
        var disabled=this.busy?'disabled':'';
        return '<div class="box flex"><div><strong>회사 공유 계획</strong>대표와 관리자만 사용합니다. 원본 엑셀은 전송하지 않습니다.<br>'+
            (this.busy?'서버 확인 중':this.message||'같은 대장을 열고 기존 계획을 먼저 확인하세요.')+
            '</div><button '+disabled+' onclick="FinanceCloud.sync(false)">회사 계획 열기</button>'+
            '<button '+disabled+' onclick="FinanceCloud.sync(true)">회사에 저장</button></div>';
    },
    sync:async function(save){
        if(!this.available()||this.busy||!Ledger.data)return;
        var data=Ledger.data,user=App.currentUser,gen=this.generation,rev=this.revision;
        var valid=()=>gen===this.generation&&data===Ledger.data&&user===App.currentUser&&this.available();
        var payload=Funds.snapshot();
        if(save&&new TextEncoder().encode(payload).length>750000)return alert('공유 용량을 초과했습니다. 파일로 저장하세요.');
        this.busy=true;Ledger.refresh();
        try{
            var hash=await Funds.signature(data);
            if(!valid())return;
            var ref=FB.doc('financeCompanies',user.companyId,'plans',hash);
            var result=await FB.transaction(async function(tx){
                var snap=await tx.get(ref);
                if(!valid())throw Error('session');
                var old=snap.exists()?snap.data():null;
                if(!save)return old;
                if((old?.revision??0)!==rev)throw Error('conflict');
                var next={revision:rev+1,editor:user.id,updatedAt:FB.serverTimestamp(),payload:payload};
                tx.set(ref,next);
                return next;
            });
            if(!valid())return;
            if(!result){this.revision=0;this.message='이 대장에 저장된 계획이 없습니다.';return;}
            if(!save){
                if(payload!==Funds.snapshot()){this.message='계획이 변경되어 불러오기를 취소했습니다.';return;}
                if(!Funds.applyPlan(JSON.parse(result.payload),true))return;
            }else if(payload===Funds.snapshot())Funds.dirty=false;
            this.revision=result.revision;
            this.message='버전 '+Number(result.revision)+(save?' 저장 완료':' 불러오기 완료');
        }catch(e){
            if(!valid())return;
            this.message=e.message==='conflict'?'서버에 다른 버전이 있습니다. 현재 작업을 파일로 보관한 뒤 회사 계획을 다시 여세요.':
                e.code==='permission-denied'?'권한 또는 운영 규칙 배포 상태를 확인하세요.':'처리하지 못했습니다. 서버 연결과 계획 형식을 확인하세요.';
        }finally{
            if(gen===this.generation){
                this.busy=false;
                if(document.getElementById('ledger'))Ledger.refresh();
            }
        }
    }
};
