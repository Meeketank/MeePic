const {chromium}=require(process.env.PW_ROOT+'/playwright');
(async()=>{const b=await chromium.launch();const p=await b.newPage({viewport:{width:1360,height:820}});const errs=[];p.on('pageerror',e=>errs.push(e.message));p.on('console',m=>m.type()==='error'&&errs.push(m.text()));await p.goto('http://localhost:4173/');await p.waitForTimeout(2500);
await p.evaluate(()=>{const m=window.__meepic;m.newDoc(600,400,'white');m.app.doc.addShape({kind:'rect',w:100,h:100},50,50);m.fire('commit');m.app.guides.v.push(300);m.selectTool('move')});
const sc=(x,y)=>p.evaluate(([x,y])=>{let s=window.__meepic.toScreen(x,y);s=Array.isArray(s)?s:[s.x,s.y];const r=document.querySelector('canvas').getBoundingClientRect();return [r.left+s[0],r.top+s[1]]},[x,y]);
const a=await sc(100,100),c=await sc(246,100);await p.mouse.move(...a);await p.mouse.down();await p.mouse.move(...c,{steps:8});await p.mouse.up();
const l=await p.evaluate(()=>{const l=window.__meepic.app.doc.cur;return [l.x,l.canvas.width]});
console.log('layer x',l[0],'width',l[1],'right edge',l[0]+l[1],'(should snap to 300; shape pad makes width 104)');console.log(errs);await b.close()})()
