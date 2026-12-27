// Needs /tmp/t.tif and /tmp/t2.tif (make with PIL: RGB 120x80 red, and 64x64 blue LZW).
const {chromium}=require(process.env.PW_ROOT+'/playwright');
(async()=>{const b=await chromium.launch();const p=await b.newPage({viewport:{width:1360,height:820}});const errs=[];p.on('pageerror',e=>errs.push(e.message));p.on('console',m=>m.type()==='error'&&errs.push(m.text()));await p.goto('http://localhost:4173/');await p.waitForTimeout(2500);
for(const f of ['/tmp/t.tif','/tmp/t2.tif']){const buf=require('fs').readFileSync(f).toString('base64');
const r=await p.evaluate(async(b64)=>{const bin=Uint8Array.from(atob(b64),c=>c.charCodeAt(0));const file=new File([bin],'x.tif',{type:'image/tiff'});await window.__meepic.openFiles([file]);const d=window.__meepic.app.doc;return [d.w,d.h,Array.from(d.cur.canvas.getContext('2d').getImageData(5,5,1,1).data)]},buf);console.log(f,JSON.stringify(r))}
console.log(errs);await b.close()})()
