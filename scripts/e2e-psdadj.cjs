const {chromium}=require(process.env.PW_ROOT+'/playwright');
(async()=>{const b=await chromium.launch();const p=await b.newPage();const errs=[];p.on('pageerror',e=>errs.push(e.message));await p.goto('http://localhost:4173/');await p.waitForTimeout(2500);
const r=await p.evaluate(async()=>{const m=window.__meepic,f=await m.fmt();m.newDoc(100,80,'white');const d=m.app.doc;d.addShape({kind:'rect',w:60,h:40,fill:'#ff0000'},10,10);await m.cmds.find(c=>c.id==='adjl_invert').run();
const blob=f.writePsd(d);const back=await f.readPsd(await blob.arrayBuffer());const names=back.doc.layers.map(l=>l.name);
const rect=back.doc.layers.find(l=>l.name==='Rect');const px=rect.canvas.getContext('2d').getImageData(20,20,1,1).data;return {n:names,px:Array.from(px)}});
console.log(JSON.stringify(r),'expect cyan (inverted red) ~[0,255,255]',errs);await b.close()})()
