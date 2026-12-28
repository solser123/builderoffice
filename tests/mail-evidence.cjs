const assert=require('node:assert/strict');
const {convert,amounts}=require('../mail-collector/evidence.cjs');
const X=require('../js/import-lib/xlsx.full.min.js');
const {createCanvas}=require('../mail-collector/node_modules/@napi-rs/canvas');
(async()=>{
    const expected={supply:1000000,tax:100000,total:1100000};
    assert.deepEqual(amounts('공급가액 1,000,000 세액 100,000'),expected);
    for(const t of ['합계 123\n합계 321','단위:천원 합계 120','합계 88321,500','공급가액 110 세액 10 합계 100'])assert.equal(amounts(t).total,null);
    assert.equal(amounts('합 계 금 액\n8,321,500원').total,8321500);
    for(const ext of ['xls','xlsx']){
        const book=X.utils.book_new();
        X.utils.book_append_sheet(book,X.utils.aoa_to_sheet([['공급가액',1000000],['세액',100000],['합계',1100000]]),'명세서');
        const {bytes,method,...values}=await convert('test.'+ext,X.write(book,{bookType:ext,type:'buffer'}));
        assert.deepEqual(values,expected);
        assert.equal(bytes.readUInt16BE(0),0xffd8);
    }
    const c=createCanvas(900,160),g=c.getContext('2d');
    g.fillStyle='white';g.fillRect(0,0,900,160);g.fillStyle='black';g.font='42px Malgun Gothic';g.fillText('합계금액 123000',20,80);
    const result=await convert('scan.png',c.toBuffer('image/png'));
    assert.equal(result.method,'OCR');assert.equal(result.bytes.readUInt16BE(0),0xffd8);
    console.log('OCR candidate',result.total,'XLS/XLSX, JPEG and amount checks passed');
})();
