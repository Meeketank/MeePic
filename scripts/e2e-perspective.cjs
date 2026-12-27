const {chromium}=require(process.env.PW_ROOT+'/playwright');
(async()=>{const b=await chromium.launch();const p=await b.newPage({viewport:{width:1360,height:820}});const errs=[];p.on('pageerror',e=>errs.push(e.message));p.on('console',m=>m.type()==='error'&&errs.push(m.text()));await p.goto('http://localhost:4173/');await p.waitForTimeout(2500);
await p.evaluate(()=>{const m=window.__meepic;m.newDoc(600,400,'white');const d=m.app.doc;const sh=d.addShape({kind:'rect',w:300,h:200,fill:'#2563eb',gradient:true},150,100);m.fire('commit')});
await p.evaluate(()=>window.__meepic.cmds.find(c=>c.id==='perspective').run());await p.waitForTimeout(300);
const ins=await p.$$('#modal input[type=range]');console.log('sliders',ins.length);
const set=async(i,v)=>{await ins[i].evaluate((e,v)=>{e.value=v;e.dispatchEvent(new Event('input',{bubbles:true}))},v)};
await set(2,-30);await set(3,15);await set(4,-30);await set(5,-15);await p.waitForTimeout(300);await p.screenshot({path:'/tmp/shots/persp.png'});
const before=await p.evaluate(()=>[window.__meepic.app.doc.cur.canvas.width,window.__meepic.app.doc.cur.canvas.height]);
await p.click('#modal >> text=Apply');await p.waitForTimeout(400);
const after=await p.evaluate(()=>[window.__meepic.app.doc.cur.canvas.width,window.__meepic.app.doc.cur.canvas.height]);console.log(before,after,errs);await b.close()})()
