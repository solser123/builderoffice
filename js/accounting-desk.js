var AccountingDesk={
    render(){
        const part=(id,title,html)=>'<details class="bo-sheet desk-section" id="desk-'+id+'" '+(document.getElementById('desk-'+id)?.open?'open':'')+'><summary>'+title+'</summary>'+html+'</details>';
        return '<section id="siteJournal" class="bo-sheet"></section>'+
            part('inbox','증빙 검토 · 장부 반영',OfficeFiles.render())+
            part('expenses','비용 승인 · 지급 처리',Costs.render())+
            part('cash','지급 계획 · 미지급금 대장',Ledger.render())+
            part('tax','세금 · 보험료',TaxPlan.render());
    },
    accounts(sale){return sale?['공사매출','제작매출','기타매출']:Store.COST_CATEGORIES},
    account(r,sale){
        const list=this.accounts(sale);
        for(const a of [r.account,r.category])if(list.includes(a))return a;
        const t=[r.file,r.name,r.preview,r.kind].join(' ');
        if(sale)return /제작|납품|잡철/.test(t)?'제작매출':/공사|기성/.test(t)||r.contractId?'공사매출':'기타매출';
        return /운송|운반|화물/.test(t)?'운송비':/도금|외주|가공/.test(t)?'외주비':/장비|크레인/.test(t)?'장비비':/인건|노무/.test(t)?'인건비':/자재|철강|배관|철물/.test(t)?'자재비':'기타';
    },
    site(r,sale){
        if(r.site||r.forecastSite)return r.site||r.forecastSite;
        const norm=PurchaseFlow.norm,v=norm(r.vendor),text=norm([r.file,r.name,r.preview].join(' '));
        const hits=Store.getSites().filter(s=>norm(s.name).length>=2&&text.includes(norm(s.name)));
        if(hits.length)return hits.length===1?hits[0].name:'';
        if(!v)return '';
        const names=new Set(sale?Store.getContracts().filter(c=>norm(c.client)===v).map(c=>c.siteName):
            Store.getCosts().filter(c=>c.approvalStatus==='승인'&&norm(c.vendor)===v).map(c=>c.siteName||'본사'));
        return names.size===1?[...names][0]||'':'';
    },
    journal(x){
        const a=x.source||x,sale=x.sale,fmt=PurchaseFlow.money,account=this.account(a,sale);
        const tax=a.vatMode==='blocked'||a.vatMode==='zero'?0:a.tax??a.vatAmount;
        const known=Number.isSafeInteger(tax)&&tax>=0&&tax<=x.amount;
        const base=account+' '+fmt(x.amount-(known?tax:0))+(known?(tax?' + '+(sale?'부가세예수금 ':'부가세대급금 ')+fmt(tax):''):' (세액 확인)');
        const contra=(sale?'외상매출금 ':x.state==='지급 완료'||x.paymentStatus==='지급완료'?'지급계정 확인 ':'외상매입금 ')+fmt(x.amount);
        return sale?[contra,base]:[base,contra];
    },
    draw(d,m){
        const root=document.getElementById('siteJournal');if(!root)return;
        const opened=new Set([...root.querySelectorAll('details[open]')].map(el=>el.dataset.site));
        root.innerHTML='<h2>현장별 매입·매출 분개</h2><p></p>';
        root.querySelector('p').textContent=m+' · 부가세 포함 거래액 기준입니다. 현장을 누르면 발생 기준 분개안을 확인할 수 있습니다. 입출금은 별도로 처리합니다.';
        const groups=new Map();
        for(const x of [...d.buy,...d.sales]){
            const key=x.siteName||(x.ledger&&!x.sale?'본사':'미배정');
            if(!groups.has(key))groups.set(key,[]);
            groups.get(key).push(x);
        }
        if(!groups.size)root.append('이달 거래가 없습니다. 위에 파일을 놓거나 기준월을 변경하세요.');
        for(const [site,rows] of groups){
            const el=document.createElement('details'),head=document.createElement('summary');
            el.dataset.site=site;el.open=opened.has(site)||site==='미배정';
            head.textContent=site+'　·　매입 '+PurchaseFlow.money(d.total(rows.filter(x=>!x.sale)))+'　 매출 '+PurchaseFlow.money(d.total(rows.filter(x=>x.sale)))+'　 '+rows.length+'건';
            el.append(head);root.append(el);
            const wrap=document.createElement('div'),table=document.createElement('table');
            wrap.style.overflowX='auto';el.append(wrap);wrap.append(table);
            function line(values){const tr=table.insertRow();for(const v of values)tr.insertCell().textContent=v}
            line(['거래일','구분','거래처','차변','대변','처리']);
            for(const x of rows.sort((a,b)=>b.date.localeCompare(a.date))){
                const r=x.source;
                line([x.date,x.sale?'매출':'매입',x.vendor,...this.journal(x),x.ledger?x.state:'']);
                if(!r)continue;
                const b=document.createElement('button');b.className='btn btn-secondary';b.textContent=r.stored?'증빙 검토':'수정';
                b.onclick=()=>{
                    if(r.stored){
                        const area=document.getElementById('desk-inbox');area.open=true;
                        for(const id of ['mailState','mailType','mailMonth','librarySearch']){
                            const input=document.getElementById(id);if(input)input.value=id==='librarySearch'?r.name:'';
                        }
                        OfficeFiles.draw();
                        const item=[...area.querySelectorAll('.file-entry')].find(el=>el.dataset.record===r.id);
                        (item||area).scrollIntoView({block:'center'});return;
                    }
                    r.editing=true;TradeScan.draw(TradeScan.panel);
                    [...document.querySelectorAll('#buyEdits section')].find(el=>el.row===r)?.scrollIntoView({block:'center'});
                };
                table.rows[table.rows.length-1].lastChild.append(b);
            }
        }
    }
};
