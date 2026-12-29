const {chromium}=require(process.env.PW_ROOT+'/playwright');
(async()=>{const b=await chromium.launch();const p=await b.newPage({viewport:{width:1360,height:820}});const errs=[];p.on('pageerror',e=>errs.push(e.message));p.on('console',m=>m.type()==='error'&&errs.push(m.text()));await p.goto('http://localhost:4173/');await p.waitForTimeout(2500);
await p.evaluate(()=>{const m=window.__meepic;m.newDoc(600,400,'white');m.app.fg='#000000';m.selectTool('text')});
const sc=(x,y)=>p.evaluate(([x,y])=>{let s=window.__meepic.toScreen(x,y);s=Array.isArray(s)?s:[s.x,s.y];const r=document.querySelector('canvas').getBoundingClientRect();return [r.left+s[0],r.top+s[1]]},[x,y]);
const a=await sc(100,150);await p.mouse.click(...a);await p.waitForTimeout(400);
await p.keyboard.press('Control+a');await p.keyboard.type('Typed live',{delay:20});await p.waitForTimeout(500);
console.log(await p.evaluate(()=>[window.__meepic.app.doc.cur.text.text,document.activeElement.className]));await p.screenshot({path:'/tmp/shots/inline.png'});console.log(errs);await b.close()})()
