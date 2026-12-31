var AccountingDesk={
    posted(month,bills,costs){
        const groups=new Map();
        const add=(r,sale)=>{
            const date=r.taxDate||(sale?r.billDate:r.date);
            if(!TradeBook.dateOK(date)||!date.startsWith(month))return;
            const key=r.siteId||r.siteName||(sale?'미배정':'본사');
            if(!groups.has(key))groups.set(key,{name:r.siteName||(sale?'미배정':'본사'),bills:[],costs:[]});
            groups.get(key)[sale?'bills':'costs'].push(r);
        };
        bills.filter(b=>b.billDate&&b.status!=='취소').forEach(b=>add(b,true));
        costs.filter(c=>c.approvalStatus==='승인').forEach(c=>add(c,false));
        return [...groups.values()].map(g=>{
            const v=TradeBook.build(+month.slice(0,4),g.bills,g.costs,null,false).rows[+month.slice(5)-1];
            const open=g.bills.reduce((n,b)=>n+Store.billingBalance(b),0);
            const due=g.costs.reduce((n,c)=>n+(c.paymentStatus==='미지급'?Number(c.amount):0),0);
            const unknown=g.costs.some(c=>!['tax','zero','blocked'].includes(c.vatMode)||c.vatMode==='tax'&&!Number.isSafeInteger(c.vatAmount));
            return {...v,name:g.name,open,due,cost:unknown?null:v.costs-v.input};
        });
    },
    home(month){
        if(!App.isAdminUser())return '';
        const rows=this.posted(month,Store.getBillings(),Store.getCosts());
        const fmt=PurchaseFlow.money,sum=k=>rows.reduce((n,r)=>n+r[k],0);
        const tax=r=>r.review||r.approx?'세액 확인':fmt(r.output-r.input);
        const tr=r=>'<tr><td>'+Store.escapeHtml(r.name)+'</td>'+[fmt(r.sales),fmt(r.open),fmt(r.costs),fmt(r.due),r.cost==null?'확인 필요':fmt(r.cost),fmt(r.output),fmt(r.input),tax(r)].map(v=>'<td class="amount">'+v+'</td>').join('')+'</tr>';
        return '<section class="cf-section" id="postedFinance"><div class="cf-section-head"><h3>'+month+' 현장별 확정 장부</h3><a href="#costs">통합 경리 →</a></div>'+
            (rows.length?'<div class="table-container" style="overflow:auto"><table style="white-space:nowrap;width:100%"><thead><tr>'+['현장','매출','받을 돈','매입','미지급','원가','매출세액','매입공제','부가세 차액'].map(t=>'<th>'+t+'</th>').join('')+'</tr></thead><tbody>'+rows.map(tr).join('')+
            tr({name:'합계',...Object.fromEntries(['sales','open','costs','due','output','input','review','approx'].map(k=>[k,sum(k)])),cost:rows.some(r=>r.cost==null)?null:sum('cost')})+
            '</tbody></table></div><small>증빙일 기준 · 매입·매출은 세액 포함, 원가는 공제 매입세액 제외. 받을 돈과 미지급은 해당 월 거래의 현재 잔액입니다. 홀딩은 제외합니다. 부가세 차액은 신고 전 참고용입니다. 미확인 '+sum('review')+'건 · 추정 '+sum('approx')+'건</small>':'이달 확정된 거래가 없습니다.')+'</section>';
    },
    render(){
        const part=(id,title,html)=>'<details class="bo-sheet desk-section" id="desk-'+id+'" '+(document.getElementById('desk-'+id)?.open?'open':'')+'><summary>'+title+'</summary>'+html+'</details>';
        return '<div id="paymentsRegister"></div><section id="siteJournal" class="bo-sheet"></section>'+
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
        PaymentRegister.draw(m);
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
