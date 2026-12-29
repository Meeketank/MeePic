const {chromium}=require(process.env.PW_ROOT+'/playwright');
(async()=>{const b=await chromium.launch();const p=await b.newPage({viewport:{width:1360,height:820}});const errs=[];p.on('pageerror',e=>errs.push(e.message));p.on('console',m=>m.type()==='error'&&errs.push(m.text()));await p.goto('http://localhost:4173/');await p.waitForTimeout(2500);
await p.evaluate(()=>{const m=window.__meepic;m.newDoc(600,400,'white');m.app.doc.addShape({kind:'rect',w:300,h:200,fill:'#2563eb'},150,100);m.fire('commit');m.selectTool('perspective')});
const sc=(x,y)=>p.evaluate(([x,y])=>{let s=window.__meepic.toScreen(x,y);s=Array.isArray(s)?s:[s.x,s.y];const r=document.querySelector('canvas').getBoundingClientRect();return [r.left+s[0],r.top+s[1]]},[x,y]);
const a=await sc(150-2,100-2),c=await sc(260,130);await p.mouse.move(...a);await p.mouse.down();await p.mouse.move(...c,{steps:8});await p.mouse.up();await p.screenshot({path:'/tmp/shots/persp2.png'});
await p.keyboard.press('Enter');await p.waitForTimeout(300);
console.log(await p.evaluate(()=>{const l=window.__meepic.app.doc.cur;return [l.x,l.y,l.canvas.width,l.canvas.height,window.__meepic.app.tool]}),errs);await b.close()})()
