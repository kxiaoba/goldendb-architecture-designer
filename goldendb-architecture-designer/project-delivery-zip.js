/* Strict stored ZIP profile. It reads bytes only, never extracts, executes or inflates. */
(function(root){
'use strict';
const MAX=64*1024*1024,MAX_ENTRIES=40,utf=new TextDecoder('utf-8',{fatal:true});
const safe=p=>typeof p==='string'&&p.length<=120&&p.split('/').every(x=>/^[a-z0-9][a-z0-9.-]*$/.test(x)&&!x.endsWith('.'));
const table=Array.from({length:256},(_,n)=>{for(let i=0;i<8;i++)n=n&1?(n>>>1)^0xedb88320:n>>>1;return n;});
function crc(bytes){let n=0xffffffff;for(const x of bytes)n=(n>>>8)^table[(n^x)&255];return (n^0xffffffff)>>>0;}
function read(bytes,profile='project'){
 const workbook=profile==='workbook';
 const allowed=workbook?p=>p==='[Content_Types].xml'||p==='_rels/.rels'||/^(?:docProps\/(?:core|app)\.xml|xl\/(?:styles\.xml|workbook\.xml|_rels\/workbook\.xml\.rels|worksheets\/sheet[1-9][0-9]*\.xml))$/.test(p):safe;
 const stop=m=>{throw Error('项目 ZIP：'+m);};
 if(!(bytes instanceof Uint8Array)||bytes.length<22||bytes.length>MAX)stop('大小不在 64 MiB 本地核验限额内。');
 const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),u16=i=>view.getUint16(i,true),u32=i=>view.getUint32(i,true);
 const end=bytes.length-22;
 if(u32(end)!==0x06054b50||u16(end+4)||u16(end+6)||u16(end+20))stop('只接受工具生成的单卷、无注释 ZIP。');
 const count=u16(end+10),directory=u32(end+16);
 if(!count||count>(workbook?256:MAX_ENTRIES)||u16(end+8)!==count||directory+u32(end+12)!==end)stop('中央目录越界、重复或超限。');
 let cursor=directory,offset=0;const out=new Map();
 for(let i=0;i<count;i++){
  if(cursor+46>end||u32(cursor)!==0x02014b50)stop('中央目录不完整。');
  const n=u16(cursor+28),next=cursor+46+n,l=u32(cursor+24),sum=u32(cursor+16);
  if(!n||n>120||next>end||u16(cursor+10)||u16(cursor+8)!==0x0800||u16(cursor+30)||u16(cursor+32)||u16(cursor+34)||u16(cursor+36)||u32(cursor+38)||
     u32(cursor+20)!==l||u32(cursor+42)!==offset||!l)stop('仅支持标准存储条目，不接受压缩、加密、链接或扩展元数据。');
  const path=utf.decode(bytes.subarray(cursor+46,next));
  if(!allowed(path)||out.has(path))stop('条目重复或路径不规范。');
  const start=offset+30+n,finish=start+l;
  if(finish>directory||u32(offset)!==0x04034b50||u16(offset+6)!==0x0800||u16(offset+8)||u16(offset+26)!==n||u16(offset+28)||
    u32(offset+14)!==sum||u32(offset+18)!==l||u32(offset+22)!==l||
    utf.decode(bytes.subarray(offset+30,start))!==path)stop('本地成员与中央目录不一致。');
  const member=bytes.subarray(start,finish);
  if(crc(member)!==sum)stop('ZIP 条目 CRC 不一致。');
  out.set(path,member);cursor=next;offset=finish;
 }
 if(cursor!==end||offset!==directory)stop('存在 ZIP 清单外字节。');
 return out;
}
const api={MAX,MAX_ENTRIES,safe,read};root.GoldenDBProjectDeliveryZip=api;
if(typeof module==='object'&&module.exports)module.exports=api;
})(globalThis);
