// Needs the MeeBG model files served with CORS on :4180 (see node /tmp/cors.cjs) and vite preview on :4173.
const {chromium}=require(process.env.PW_ROOT+'/playwright');
(async()=>{const b=await chromium.launch();const p=await b.newPage({viewport:{width:1360,height:820}});const errs=[];p.on('pageerror',e=>errs.push(e.message));p.on('console',m=>m.type()==='error'&&errs.push(m.text().slice(0,200)));
await p.addInitScript(()=>localStorage.setItem('meepic-bg-base','http://localhost:4180/imgly/'));
await p.goto('http://localhost:4173/');await p.waitForTimeout(2500);
await p.evaluate(()=>{const m=window.__meepic;m.newDoc(400,400,'white');const c=m.app.doc.cur.canvas,g=c.getContext('2d');g.fillStyle='#9ec5a0';g.fillRect(0,0,400,400);g.fillStyle='#d8a07a';g.beginPath();g.ellipse(200,180,70,90,0,0,7);g.fill();g.fillStyle='#2b4c9b';g.fillRect(120,260,160,140);m.app.doc.touch(m.app.doc.cur)});
const t0=Date.now();await p.evaluate(()=>window.__meepic.cmds.find(c=>c.id==='removebg').run());
const r=await p.evaluate(()=>{const c=window.__meepic.app.doc.cur.canvas,d=c.getContext('2d').getImageData(0,0,c.width,c.height).data;let t=0,o=0;for(let i=3;i<d.length;i+=4){if(d[i]<20)t++;else if(d[i]>235)o++}return {transparent:t,opaque:o,corner:d[3],centre:d[(180*400+200)*4+3]}});
console.log(JSON.stringify(r),'secs',(Date.now()-t0)/1000,errs);await b.close()})()
