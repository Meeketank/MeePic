const {chromium}=require(process.env.PW_ROOT+'/playwright');
(async()=>{const b=await chromium.launch();const p=await b.newPage({viewport:{width:1360,height:820}});const errs=[];p.on('pageerror',e=>errs.push(e.message));p.on('console',m=>m.type()==='error'&&errs.push(m.text()));await p.goto('http://localhost:4173/');await p.waitForTimeout(2500);
await p.evaluate(()=>window.__meepic.newDoc(600,400,'white'));await p.waitForTimeout(300);
await p.mouse.click(700,400,{button:'right'});await p.waitForTimeout(300);
const items=await p.$$eval('#menu .mi',e=>e.map(x=>x.textContent));console.log(items.join(' | '));await p.screenshot({path:'/tmp/shots/ctx.png'});
await p.keyboard.press('Escape');await p.mouse.click(300,300);
const z0=await p.evaluate(()=>window.__meepic.app.zoom);await p.mouse.move(700,400);await p.keyboard.down('Control');await p.mouse.wheel(0,-300);await p.keyboard.up('Control');await p.waitForTimeout(200);
console.log('zoom',z0,'->',await p.evaluate(()=>window.__meepic.app.zoom),'page scale',await p.evaluate(()=>visualViewport.scale));console.log(errs);await b.close()})()
