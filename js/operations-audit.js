// 회사 대장 전체를 한 번씩 대조한다. 과거 배분액과 적용 단가는 자동으로 고치지 않는다.
var OperationsAudit = {
    // 반품이 있더라도 이미 발생한 운송비는 확인한다. 취소한 출하는 제외한다.
    missingCosts(job){
        if(job.type!=='제작')return [];
        const active=job.events.filter(e=>!e.voided);
        const costs=new Set(active.filter(e=>e.category&&Number(e.amount)>0).map(e=>e.category));
        const missing=[];
        if(!costs.has('노무')&&!costs.has('인건비'))missing.push('인건비');
        if(!costs.has('재료')&&!costs.has('자재비'))missing.push('자재비');
        if((job.plater?.trim()||job.inDay||job.outDay)&&!costs.has('도금')&&!costs.has('도금비'))missing.push('도금비');
        if(active.some(e=>e.kind==='출하'&&Number(e.qty)>0)&&!costs.has('운송')&&!costs.has('운송비'))missing.push('운송비');
        return missing;
    },
    check(book, {costs=[],work={},logs=[],materials=[],people=[],contracts=[],bills=[],sites=[]}) {
        const findings=[], groups=new Map(), sources=new Map(), linked=new Map();
        const index=rows=>new Map(rows.map(x=>[x.id,x]));
        const jobs=index(book.jobs), approved=index(costs), stock=index(logs), catalog=index(materials);
        const persons=index(people), agreements=index(contracts), locations=index(sites);
        const label=j=>[j.number,j.line,j.title].filter(Boolean).join(' · ');
        const qty=x=>Math.round(Number(x)*1000);
        const money=n=>Number(n).toLocaleString('ko-KR')+'원';
        const add=(code,subject,detail)=>findings.push({code,subject,detail});
        for(const job of book.jobs){
            const subject=label(job), site=locations.get(job.site), contract=agreements.get(job.contract);
            const missing=this.missingCosts(job);
            if(missing.length)add('unallocatedCosts',subject,missing.join(' · ')+' 미배분. 무상 제공, 비용 미발생 또는 다른 비목에 포함된 경우인지 확인하세요.');
            if(job.site&&!site)add('siteMissing',subject,'연결 현장 확인 필요');
            if(job.contract){
                if(!contract||contract.status==='해지')add('contractMissing',subject,'계약 누락 또는 해지');
                else if(site&&(contract.siteId?site.id!==contract.siteId:site.name!==contract.siteName))
                    add('siteMismatch',subject,'주문과 계약의 현장이 다릅니다.');
            }
            for(const e of job.events){
                if(e.voided||(!e.costId&&!e.allocation))continue;
                const key=e.costId?'cost:'+e.costId:e.allocation;
                if(!groups.has(key))groups.set(key,[]);
                groups.get(key).push({job,e});
            }
        }

        for(const [key,items] of groups){
            const subject=[...new Set(items.map(x=>label(x.job)))].join(' / ');
            const events=items.map(x=>x.e), first=events[0];
            const note=(code,s)=>add(code,subject,(first.date||'')+' '+s);
            if(first.costId){
                const c=approved.get(first.costId);
                if(!c){note('costMissing','배분한 비용의 원본이 없습니다.');continue}
                if(c.approvalStatus!=='승인')note('costStatus',c.name+' 승인 상태 확인 필요');
                const delta=Number(c.amount)-events.reduce((s,e)=>s+Number(e.amount),0);
                if(!Number.isFinite(delta))note('costInvalid','비용 금액 확인 필요');
                else if(delta<0)note('costOver',c.name+' 초과 배분 '+money(-delta));
                else if(delta>0&&c.approvalStatus==='승인')note('costPartial',c.name+' 남은 배분 가능액 '+money(delta));
                continue;
            }
            const labor=key.startsWith('work:'), id=key.slice(key.indexOf(':')+1);
            const [person,site,day]=id.split('__'), log=stock.get(id);
            const current=labor?work[id]:log?.quantity;
            const kind=labor?'공수':'자재 출고';
            if((labor&&!persons.has(person))||(!labor&&log?.type!=='out')||!(current>0)){
                note('sourceMissing',kind+' 원본 누락 또는 취소');continue;
            }
            if(items.some(({job,e})=>labor?job.site!==site||e.date!==day:log.date!==e.date))
                note('sourceMismatch',kind+' 날짜 또는 현장 불일치');
            const price=labor?persons.get(person).dailyWage:catalog.get(log.materialId)?.unitPrice;
            if(price!=null&&events.some(e=>Number(e.price)!==Number(price)))
                note('priceDiff',kind+' 적용 단가가 현재 단가와 다릅니다. 당시 단가를 확인하세요.');
            const assigned=events.reduce((s,e)=>s+qty(e.units),0);
            if(assigned>qty(current))note('unitsOver',kind+' 초과 배분 '+assigned/1000+' / 원본 '+qty(current)/1000);
            else if(events.some(e=>e.sourceUnits!=null&&qty(e.sourceUnits)!==qty(current)))
                note('unitsChanged',kind+' 원본 수량 변경 · 현재 '+qty(current)/1000);
        }

        for(const b of bills){
            if(!b.jobId&&!b.sourceEvent)continue;
            const job=jobs.get(b.jobId), title=[b.billDate,b.round&&b.round+'회차'].filter(Boolean).join(' ');
            if(!job){add('jobMissing',title,'기성에 연결된 주문이 없습니다.');continue}
            const subject=label(job)+' / '+title;
            if(!b.contractId||b.contractId!==job.contract)add('contractMismatch',subject,'기성 계약과 주문 계약이 다릅니다.');
            if(b.sourceEvent){
                if(!job.events.some(e=>e.kind==='명세서'&&!e.voided&&e.id===b.sourceEvent))
                    add('invoiceMissing',subject,'연결 명세서 누락 또는 취소');
                if(sources.has(b.sourceEvent))add('invoiceRepeated',subject,'같은 명세서가 여러 기성에 연결됐습니다.');
                sources.set(b.sourceEvent,true);
            }
            if(!b.billDate)continue;
            if(!linked.has(job))linked.set(job,[]);
            linked.get(job).push(b);
            if(!(b.jobQty>0)||!(b.billAmount>0))add('billInvalid',subject,'청구 수량 또는 금액 확인 필요');
            if(+b.paidAmount>+b.billAmount)add('overpaid',subject,'청구액 초과 입금 '+money(b.paidAmount-b.billAmount));
        }
        for(const [job,rows] of linked){
            // 같은 날의 검수와 청구는 합산한 뒤 비교한다.
            const days=new Map();
            const update=(date,n)=>days.set(date,(days.get(date)||0)+n);
            for(const e of job.events){
                if(!e.voided&&['검수','검수취소'].includes(e.kind))update(e.date,qty(e.qty)*(e.kind==='검수'?1:-1));
            }
            for(const b of rows)update(b.billDate,-qty(b.jobQty||0));
            let balance=0;
            for(const date of [...days.keys()].sort()){
                balance+=days.get(date);
                if(balance<0){
                    add('billOver',label(job),date+' 검수 수량 초과 청구 '+(-balance/1000)+(job.unit||''));
                    break;
                }
            }
        }
        return findings;
    },
    render(book,store){
        const rows=this.check(book,{costs:store.getCosts(),work:store.getSiteGongsuData(),logs:store.getMaterialLogs(),
            materials:store.getMaterials(),people:store.getPersonnel(),contracts:store.getContracts(),
            bills:store.getBillings(),sites:store.getSites()});
        const esc=x=>store.escapeHtml(String(x));
        return '<details><summary>원가·기성 대조 '+rows.length+'건 · 회사 전체 / 모든 기간</summary>'+
            '<small>연결된 자료 기준입니다. 부분 배분과 현재 단가 차이는 검토 대상이며 원본을 변경하지 않습니다.</small>'+
            rows.map(r=>'<p><strong>'+esc(r.subject)+'</strong>　'+esc(r.detail)+'</p>').join('')+'</details>';
    }
};
