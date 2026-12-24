var Workspace = {
    groups:[
        ['홈','dashboard'],['현장','sites','workinput','materials','safety'],
        ['제작·납품','operations'],['견적·계약·기성','estimates','contracts','billings'],['인사·노무','personnel'],
        ['회계·세무','costs','cash','tax','inbox'],['문서·결재','documents','templates','approvals'],['설정','team']
    ],
    draw:function(){
        var html='',sub='',current=App.currentPage;
        this.groups.forEach(function(group){
            var links=group.slice(1).filter(k=>!App.pages[k].adminOnly||App.isAdminUser());
            if(!links.length)return;
            var on=links.includes(current);
            html+='<a class="nav-item '+(on?'selected':'')+'" href="#'+links[0]+'">'+group[0]+'</a>';
            if(on&&links.length>1)sub=links.map(k=>'<a class="'+(k===current?'chosen':'')+'" href="#'+k+'">'+App.pages[k].title+'</a>').join('');
        });
        document.querySelector('.gnb-menu').innerHTML=html;
        return sub?'<nav class="bo-sub" aria-label="세부 업무">'+sub+'</nav>':'';
    }
};
