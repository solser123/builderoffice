// 원가와 출하 수량은 원장 이벤트에서 다시 계산한다. 청구·수금은 기존 장부를 참조한다.
var OperationBook = {
    categories:['노무','재료','장비','외주','현장경비','도금비','운송비'],
    blank(){return {clients:[],jobs:[],locks:[],history:[]}},
    norm(x){return String(x||'').normalize('NFKC').replace(/\s/g,'').toLowerCase()},
    client(book,name){
        return book.clients.find(c=>[c.name,...c.aliases].some(s=>this.norm(s)===this.norm(name)));
    },
    addClient(book,c){
        if(!c.name||[c.name,...c.aliases].some(s=>this.client(book,s)))throw Error('이미 등록된 거래처 또는 별칭입니다.');
        book.clients.push(c);
    },
    fingerprint(book,r){
        return JSON.stringify([this.client(book,r.vendor)?.id||this.norm(r.vendor),r.date,+r.amount,this.norm(r.name)]);
    },
    active(job){return job.events.filter(e=>!e.voided)},
    totals(job,bills=[]){
        const events=this.active(job),sum=(kind,k='qty')=>events.filter(e=>e.kind===kind).reduce((s,e)=>s+Number(e[k]||0),0);
        const round=n=>Math.round(n*1000)/1000;
        const shipped=round(sum('출하')-sum('반품')),accepted=round(sum('검수')-sum('검수취소'));
        const linked=bills.filter(b=>b.jobId===job.id&&b.billDate);
        const billed=linked.reduce((s,b)=>s+Number(b.billAmount),0);
        const units=round(linked.reduce((s,b)=>s+Number(b.jobQty||0),0));
        const costs=this.categories.map(cat=>events.filter(e=>e.category===cat).reduce((s,e)=>s+Number(e.amount),0));
        const actual=costs.reduce((a,b)=>a+b,0);
        const estimate=job.openPO===''||job.remaining===''?null:actual+Number(job.openPO)+Number(job.remaining);
        return {shipped,accepted,units,left:round(job.qty-shipped),waiting:round(shipped-accepted),unbilled:round(accepted-units),
            costs,actual,estimate,margin:estimate===null||job.sales===''?null:Number(job.sales)-estimate,
            billed,receivable:linked.reduce((s,b)=>s+Math.max(0,b.billAmount-(+b.paidAmount||0)),0),
            issues:events.filter(e=>e.kind==='안전점검'&&e.result==='불량'&&!e.fixed).length};
    },
    validate(book,job,bills){
        if(!book.clients.some(c=>c.id===job.client)||!job.title||!job.number||!(job.qty>0))throw Error('거래처, 주문번호, 품명과 수량을 확인하세요.');
        if(book.jobs.some(j=>j.id!==job.id&&j.client===job.client&&this.norm(j.number)===this.norm(job.number)&&this.norm(j.line)===this.norm(job.line)))throw Error('해당 거래처에 같은 주문번호와 품목 순번이 있습니다.');
        const dates=[job.start,job.made,job.inDay,job.outDay].filter(Boolean);
        if(dates.some((d,i)=>i&&d<dates[i-1])||job.due&&job.due<job.start)throw Error('접수일과 제작·도금·납기 순서를 확인하세요.');
        let sent=0,ok=0;
        for(const e of this.active(job).slice().sort((a,b)=>a.date.localeCompare(b.date))){
            if(e.date<job.start)throw Error('접수일 이전 기록이 있습니다.');
            if(e.kind==='출하')sent+=Math.round(e.qty*1000);
            if(e.kind==='반품')sent-=Math.round(e.qty*1000);
            if(e.kind==='검수')ok+=Math.round(e.qty*1000);
            if(e.kind==='검수취소')ok-=Math.round(e.qty*1000);
            if(ok<0||ok>sent||sent>Math.round(job.qty*1000))throw Error('출하·검수·반품의 일자와 잔량을 확인하세요. 검수 후 반품은 검수취소가 먼저입니다.');
        }
        if(this.totals(job,bills).unbilled<0)throw Error('기청구 수량보다 검수 수량이 적습니다.');
    },
    locked(book,d){return !!d&&book.locks.includes(d.slice(0,7))},
    add(book,job,e,bills){
        if(this.locked(book,e.date))throw Error('마감한 월입니다.');
        if(['출하','반품','검수','검수취소'].includes(e.kind)){
            if(!(e.qty>0))throw Error('수량을 입력하세요.');
        }
        if(e.category&&(!Number.isSafeInteger(e.amount)||e.amount<=0))throw Error('원가 금액을 확인하세요.');
        const all=book.jobs.flatMap(j=>this.active(j));
        if(e.kind==='명세서'&&all.some(x=>x.kind===e.kind&&this.fingerprint(book,x)===this.fingerprint(book,e)))throw Error('동일 거래처·날짜·건명·금액의 명세서가 이미 연결됐습니다.');
        if(e.costId&&all.filter(x=>x.costId===e.costId).reduce((s,x)=>s+x.amount,0)+e.amount>e.limit)throw Error('등록 비용의 배분 가능액을 초과했습니다.');
        job.events.push(e);
        try{this.validate(book,job,bills)}catch(err){job.events.pop();throw err}
    }
};
