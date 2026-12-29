const {chromium}=require(process.env.PW_ROOT+'/playwright');
(async()=>{const b=await chromium.launch();const p=await b.newPage({viewport:{width:1360,height:820}});const errs=[];p.on('pageerror',e=>errs.push(e.message));p.on('console',m=>m.type()==='error'&&errs.push(m.text()));await p.goto('http://localhost:4173/');await p.waitForTimeout(2500);
const r=await p.evaluate(async()=>{const m=window.__meepic,d=m.app.doc;m.newDoc(300,200,'white');const dd=m.app.doc;dd.addShape({kind:'rect',w:100,h:80,fill:'#000'},100,60);
const H=()=>{const r=dd.render(1);return r.getContext('2d').getImageData(0,0,300,200).data[(100*300+98)*4]};
const before=H();await m.cmds.find(c=>c.id==='sf_gaussianBlur').run();const blurred=H();
const l=dd.cur;l.adjust.params.radius=0;dd.touch(l);const after0=H();
l.visible=false;dd.touch(l);const hidden=H();
const f=await m.fmt();const blob=await f.writeMeePic(dd);const back=await f.readMeePic(await blob.arrayBuffer());const kept=back.layers.some(x=>x.adjust&&x.adjust.type.startsWith('f:'));
return {before,blurred,after0,hidden,kept,ids:m.cmds.filter(c=>c.menu==='Smart filter').length}});
console.log(JSON.stringify(r),'(blurred edge should be lighter than before; radius 0 or hidden returns to before)',errs);await b.close()})()
