const {chromium}=require(process.env.PW_ROOT+'/playwright');
(async()=>{const b=await chromium.launch();const p=await b.newPage({viewport:{width:1360,height:820}});const errs=[];p.on('pageerror',e=>errs.push(e.message));p.on('console',m=>m.type()==='error'&&errs.push(m.text()));await p.goto('http://localhost:4173/');await p.waitForTimeout(2500);
const r=await p.evaluate(async()=>{const m=window.__meepic,out={};
const mk=()=>{m.newDoc(400,400,'white');const d=m.app.doc,c=d.cur.canvas,g=c.getContext('2d');for(let i=0;i<40;i++){g.fillStyle=i%2?'#000':'#fff';g.fillRect(i*10,0,10,400)}d.touch(d.cur);return d};
const run=(smart)=>{const d=mk();if(smart)m.cmds.find(c=>c.id==='smart').run();
for(const s of (smart?[0.13,1]:[0.13,1/0.13])){m.selectTool('transform');m.setXf({sx:s});m.applyTransform()}
const c=d.cur.canvas;const px=c.getContext('2d').getImageData(0,0,c.width,c.height).data;let grey=0;for(let i=0;i<px.length;i+=4){if(px[i]>40&&px[i]<215)grey++}return {w:c.width,greyPixels:grey,smart:!!d.cur.smart}};
out.normal=run(false);out.smart=run(true);
const f=await m.fmt();const d=m.app.doc;const bl=await f.writeMeePic(d);const back=await f.readMeePic(await bl.arrayBuffer());out.saved=back.layers.some(l=>l.smart&&l.smart.src&&l.smart.src.width===400);return out});
console.log(JSON.stringify(r),'(shrink to 13% then back: smart returns to full contrast and width 400, normal ends blurred with lower contrast)',errs);await b.close()})()
