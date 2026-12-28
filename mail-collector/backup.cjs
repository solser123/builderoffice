const fs=require('node:fs/promises'),path=require('node:path'),zip=require('yauzl');
const maxMail=30*1024*1024;
async function scan(folder,seen,processMail,save){
    let added=0,read=0,failed=0,skipped=0;
    async function accept(bytes){
        added+=await processMail(bytes,save);
        read++;
    }
    for(const item of await fs.readdir(folder,{withFileTypes:true})){
        if(!item.isFile()||!/\.(eml|zip)$/i.test(item.name))continue;
        const file=path.join(folder,item.name);
        try{
            const stat=await fs.lstat(file);
            if(!stat.isFile())continue;
            const key=stat.size+'-'+stat.mtimeMs;
            if(seen.get(file)===key)continue;
            if(/\.eml$/i.test(file)){
                if(stat.size>maxMail){skipped++;continue;}
                await accept(await fs.readFile(file));
            }else{
                const archive=await zip.openPromise(file,{lazyEntries:true,autoClose:false});
                try{
                    let budget=512*1024*1024;
                    if(archive.entryCount>5000)throw Error('limit');
                    for await(const entry of archive.eachEntry()){
                        if(!/\.eml$/i.test(entry.fileName))continue;
                        if(entry.isEncrypted()||entry.uncompressedSize>maxMail){skipped++;continue;}
                        if((budget-=entry.uncompressedSize)<0)throw Error('limit');
                        const parts=[];
                        for await(const block of await archive.openReadStreamPromise(entry))parts.push(block);
                        await accept(Buffer.concat(parts));
                    }
                }finally{archive.close();}
            }
            seen.set(file,key);
        }catch(e){
            if(e.code==='permission-denied')throw e;
            failed++;
        }
    }
    return {read,added,skipped,failed};
}
module.exports={scan};
