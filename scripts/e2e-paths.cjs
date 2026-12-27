// Magnetic lasso follows an edge; Bezier pen makes a curved selection.
const {chromium}=require(process.env.PW_ROOT+'/playwright');
(async()=>{const b=await chromium.launch();const p=await b.newPage({viewport:{width:1360,height:820}});const errs=[];p.on('pageerror',e=>errs.push(e.message));p.on('console',m=>m.type()==='error'&&errs.push(m.text()));await p.goto('http://localhost:4173/');await p.waitForTimeout(2500);const res={};
await p.evaluate(()=>{const m=window.__meepic;m.newDoc(600,400,'white');const g=m.app.doc.cur.canvas.getContext('2d');g.fillStyle='#fff';g.fillRect(0,0,600,400);g.fillStyle='#222';g.beginPath();g.arc(300,200,60,0,7);g.fill();m.app.doc.touch(m.app.doc.cur);m.app.doc.commit('s');m.fire('commit')});
const sc=(x,y)=>p.evaluate(([x,y])=>{let s=window.__meepic.toScreen(x,y);s=Array.isArray(s)?s:[s.x,s.y];const r=document.querySelector('canvas').getBoundingClientRect();return [r.left+s[0],r.top+s[1]]},[x,y]);
const area=()=>p.evaluate(()=>{const s=window.__meepic.app.doc.sel;if(!s)return 0;const d=s.getContext('2d').getImageData(0,0,s.width,s.height).data;let n=0;for(let i=3;i<d.length;i+=4)if(d[i]>128)n++;return n});
await p.evaluate(()=>window.__meepic.selectTool('magnetic'));
let pts=[];for(let i=0;i<=40;i++){const a=i/40*6.283;pts.push(await sc(300+Math.cos(a)*(68),200+Math.sin(a)*(68)))}
await p.mouse.move(...pts[0]);await p.mouse.down();for(const q of pts.slice(1))await p.mouse.move(...q,{steps:3});await p.mouse.up();await p.waitForTimeout(400);
const a1=await area();res['magnetic lasso area '+a1+' (disc 11310, rough path would be 14500)']=a1>10000&&a1<12600;
await p.keyboard.press('Control+d');
// bezier pen to selection
await p.evaluate(()=>{window.__meepic.selectTool('pen');});
const ck=await p.$('label:has-text("Make a selection instead") input');if(ck)await ck.check();
const A=await sc(100,100),B=await sc(300,100),C=await sc(300,300),D=await sc(100,300);
for(const [q,h] of [[A,[40,0]],[B,[40,0]],[C,[-40,0]],[D,[-40,0]]]){await p.mouse.move(...q);await p.mouse.down();await p.mouse.move(q[0]+h[0],q[1]+h[1],{steps:4});await p.mouse.up()}
await p.keyboard.press('Enter');await p.waitForTimeout(400);
const a2=await area();res['bezier pen selection area '+a2+' (curved, bigger than 0 and not the 200x200 polygon)']=a2>8000&&a2!==40000;
console.log(JSON.stringify(res,null,1));console.log('errors',errs);await b.close()})()
