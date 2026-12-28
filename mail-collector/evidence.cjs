const {createCanvas,loadImage}=require('@napi-rs/canvas');
const path=require('node:path');
const lib=path.resolve(__dirname,'../js/import-lib');
const limit=()=>{throw Error('image limit')};
function sheet(w,h){
    if(!(w>0&&h>0&&w<=4000&&h<=24000&&w*h<=32000000))limit();
    const c=createCanvas(w,h),g=c.getContext('2d');
    g.fillStyle='white';g.fillRect(0,0,w,h);g.fillStyle='#132846';return c;
}
function amounts(text){
    const t=text.replace(/[ \t₩￦]/g,'').replace(/(공급가액|세액|부가세|합계금액|청구금액|합계|총액)[:：]?\n(?=-?\d)/g,'$1:');
    function read(label){
        const hits=[...t.matchAll(new RegExp('(?:'+label+')(?:합계금액|합계|금액)?[:：]?(-?(?:\\d{1,3}(?:,\\d{3})+|\\d+))(?![\\d,.])','g'))];
        const values=new Set(hits.map(m=>Number(m[1].replaceAll(',',''))));
        const [n]=values;
        return values.size===1&&Number.isSafeInteger(n)&&Math.abs(n)<1e15?n:null;
    }
    if(/단위[:：]?(천|만|백만)원/.test(t))return {supply:null,tax:null,total:null};
    const supply=read('공급가액|공급금액'),tax=read('세액|부가가치세|부가세');
    let total=read('(?<!공급가액|세액|부가세|소계)(?:총합계|합계금액|청구금액|총액|합계)');
    if(supply!==null&&tax!==null){
        const sum=supply+tax;
        if(total!==null&&sum!==total||Math.abs(sum)>=1e15)return {supply:null,tax:null,total:null};
        total=sum;
    }
    return {supply,tax,total};
}
async function ocr(c){
    const worker=await require('tesseract.js').createWorker('kor',1,{langPath:lib,cacheMethod:'none',gzip:true});
    try{return (await worker.recognize(c.toBuffer('image/png'))).data.text;}
    finally{await worker.terminate();}
}
function grid(rows){
    if(!rows.length||rows.length>500)limit();
    const widths=[];
    for(const r of rows){
        if(r.length>40)limit();
        r.forEach((v,i)=>widths[i]=Math.max(widths[i]||80,Math.min(600,String(v).length*22+24)));
    }
    const w=widths.reduce((a,b)=>a+b,0)+32,c=sheet(Math.max(900,w),rows.length*44+32),g=c.getContext('2d');
    g.font='21px "Malgun Gothic"';g.strokeStyle='#c7d6e8';
    rows.forEach((r,i)=>{let x=16;r.forEach((v,j)=>{
        g.strokeRect(x,16+i*44,widths[j],44);
        g.fillText(String(v),x+8,46+i*44,widths[j]-16);x+=widths[j];
    })});
    return c;
}
async function convert(name,b){
    let c,text='',method='문자',data;
    if(/\.pdf$/i.test(name)){
        const pdf=await import('pdfjs-dist/legacy/build/pdf.mjs');
        const base=path.dirname(require.resolve('pdfjs-dist/package.json')).replaceAll('\\','/')+'/';
        const doc=await pdf.getDocument({data:new Uint8Array(b),isEvalSupported:false,useSystemFonts:true,
            cMapUrl:base+'cmaps/',cMapPacked:true,standardFontDataUrl:base+'standard_fonts/',maxImageSize:32000000}).promise;
        try{
            if(doc.numPages>12)limit();
            const pages=[];let h=0;
            for(let i=1;i<=doc.numPages;i++){
                const p=await doc.getPage(i),v=p.getViewport({scale:1500/p.getViewport({scale:1}).width});
                pages.push({p,v,y:h});h+=Math.ceil(v.height)+6;
            }
            c=sheet(1500,h);
            for(const {p,v,y} of pages){
                const page=sheet(1500,Math.ceil(v.height));
                await p.render({canvasContext:page.getContext('2d'),viewport:v}).promise;
                c.getContext('2d').drawImage(page,0,y);
                let line=(await p.getTextContent()).items.map(x=>x.str+(x.hasEOL?'\n':' ')).join('');
                if(!/\d{3}/.test(line)&&line.trim().length<80){method='OCR';line=await ocr(page);}
                text+=line+'\n';
            }
        }finally{await doc.destroy();}
    }else if(/\.xlsx?$/i.test(name)){
        const X=require('../js/import-lib/xlsx.full.min.js');
        const book=X.read(b,{type:'buffer',sheetRows:501,cellHTML:false});
        const rows=[];
        for(const key of book.SheetNames){
            const s=book.Sheets[key];if(!s['!ref']||book.Workbook?.Sheets?.find(x=>x.name===key)?.Hidden)continue;
            const range=X.utils.decode_range(s['!fullref']||s['!ref']);
            if(range.e.r>499||range.e.c>39)limit();
            rows.push([key],...X.utils.sheet_to_json(s,{header:1,defval:'',blankrows:false,raw:false}));
            if(rows.length>500)limit();
        }
        c=grid(rows);text=rows.map(r=>r.join(' ')).join('\n');method='표';
    }else if(/\.xml$/i.test(name)){
        const {XMLParser}=require('fast-xml-parser');
        const obj=new XMLParser({removeNSPrefix:true,processEntities:false,parseTagValue:false}).parse(b.toString());
        const sum=obj.TaxInvoice?.TaxInvoiceTradeSettlement?.SpecifiedMonetarySummation;
        if(!sum)throw Error('unknown xml');
        const rows=[['전자세금계산서','금액 요약 (원)'],['공급가액',sum.ChargeTotalAmount??''],['세액',sum.TaxTotalAmount??''],['합계금액',sum.GrandTotalAmount??'']];
        text=rows.map(r=>r.join(' ')).join('\n');c=grid(rows);method='XML 요약';
    }else{
        const image=await loadImage(b),scale=Math.min(1,2400/Math.max(image.width,image.height));
        c=sheet(Math.ceil(image.width*scale),Math.ceil(image.height*scale));
        c.getContext('2d').drawImage(image,0,0,c.width,c.height);method='OCR';text=await ocr(c);
    }
    data=amounts(text);
    const bytes=c.toBuffer('image/jpeg',89);
    if(bytes.length>20971520)limit();
    return {bytes,method,...data};
}
module.exports={convert,amounts};
